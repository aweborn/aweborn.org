/**
 * Files from a nearby phone (Phase 06 → Assets from a nearby device; Alex, 2026-12-23).
 *
 * Two phones that already share a mesh link (src/lib/mesh.ts) pass each other the heavy
 * files of the world they are both in, so a newcomer on a weak signal takes a model from
 * the phone beside it instead of from the internet. This file is the protocol, with no
 * browser in it: src/lib/peerAssets.ts gives it the data channel, the device's cache and
 * the server's word on what a file must hash to.
 *
 * The rules it keeps:
 *   - **Nothing from a peer is used unchecked, and nothing the server wouldn't serve.** Before
 *     asking a peer, the asker asks the server what the file must hash to (`digest`), and then
 *     checks every byte it gets against that. A model's name is the hash of its original, not
 *     of the web copy phones download, so only the server knows. A sound's name is its hash,
 *     but the server is still asked: a file it has blocked gets no answer, and with no answer
 *     no peer is asked, so a block reaches phones that could otherwise keep trading the file.
 *   - **A phone gives only what it loaded itself, in the world both are in.** Not whatever
 *     its cache holds: a peer could otherwise learn which other worlds it has visited.
 *   - **Nothing passes in an 18+ world** (`place()` answers null there) until the mesh has
 *     its door check.
 *   - **A phone gives a file only to a peer that names its hash**, which it gets from the
 *     server. Whatever gates the server's answer later gates the peer copy too.
 *   - **A crowd can't drain a phone:** a few transfers at a time, a cap on what one peer
 *     may take, a short queue.
 *
 * On the wire (the link's second data channel): JSON text for the small messages
 *   {t:"want", w, f, d}   give me file f of world w; I expect hash d
 *   {t:"head", f, id, n}  here it comes: n bytes, as transfer id
 *   {t:"miss", f}         I don't have it, or won't give it
 *   {t:"wait", f}         you'll get it, after the ones ahead of it (it is in my queue)
 *   {t:"busy", f}         my queue is full: ask again in a moment
 *   {t:"cancel", f}       stop: I have it from elsewhere
 * and binary for the bytes: [u32 id][u32 offset] then up to 16 KB, in order.
 */

/** What may pass between phones: models and sounds under their content-addressed names. */
export const PEER_FILE = /^[a-f0-9]{64}\.(glb|mp3|wav)$/;
const HEX64 = /^[a-f0-9]{64}$/;
/** One binary message, header included (a safe size on every browser's SCTP stack). */
export const PEER_CHUNK = 16 * 1024;
const HEADER = 8;
/** The largest file taken from or given to a peer (web copies of models are 1 to 2 MB). */
export const PEER_MAX_FILE = 24 * 1024 * 1024;
/** What one peer may take from this page in total. */
export const PEER_MAX_PER_PEER = 200 * 1024 * 1024;
/** Wants one peer may have waiting here. */
const MAX_WAITING = 24;
/** Transfers going out at once, over all peers. */
const MAX_SENDING = 2;
/** Transfers coming in at once from one peer. */
const MAX_INCOMING = 4;
/** Worlds whose loaded files are remembered (a page that comes back to a world doesn't load its models again). */
const ASKED_PLACES = 8;

/** One link's file channel. */
export interface PeerPort {
  text(message: string): void;
  /** Resolves when the channel can take more (backpressure); rejects when it has closed. */
  bytes(frame: Uint8Array): Promise<void>;
}

export interface PeerDeps {
  /** Lower-case hex SHA-256. */
  sha256(bytes: Uint8Array): Promise<string>;
  /** This device's own copy of a file, or null. */
  held(file: string): Promise<Uint8Array | null>;
  /** What the server says the file it serves under this name hashes to; null when it won't say (blocked, gone, unreachable). */
  digest(file: string): Promise<string | null>;
  /** The world this page is in ("" = space); null where nothing may pass between phones. */
  place(): string | null;
}

export interface PeerOptions {
  /** A peer that hasn't started answering a want in this time is passed over. */
  headWaitMs?: number;
  /** ...unless it said the file is in its queue: then it has this long to start. */
  queueWaitMs?: number;
  /** A peer whose queue was full is asked again after this long. */
  busyRetryMs?: number;
  /** A transfer with no bytes for this long is dropped. */
  stallMs?: number;
  maxPerPeer?: number;
  /**
   * How long a load runs before a peer is asked. A file this device already has comes
   * back from its own cache in a few milliseconds; that load should ask nobody anything.
   */
  askAfterMs?: number;
}

export interface PeerWant {
  /** The file, checked. Never rejects; stays pending when no peer gives it. */
  bytes: Promise<Uint8Array>;
  /** Resolves once every peer connected so far has been asked and none gave it. */
  gaveUp: Promise<void>;
  /** The caller has the file from elsewhere. */
  cancel(): void;
}

interface Want {
  file: string;
  place: string;
  /** undefined: not looked up yet; null: being looked up. */
  expect: string | null | undefined;
  tried: Set<PeerPort>;
  current: PeerPort | null;
  timer: ReturnType<typeof setTimeout> | null;
  /** No peer (and not the server) is asked before this time. */
  notBefore: number;
  held: boolean;
  done: boolean;
  /** Loads of this file waiting on this want (two parts of the page can load one file at once). */
  refs: number;
  bytes: Promise<Uint8Array>;
  gaveUp: Promise<void>;
  resolve: (b: Uint8Array) => void;
  giveUp: () => void;
}

interface Incoming {
  file: string;
  /** The size the peer announced; memory is only taken as the bytes really arrive. */
  size: number;
  parts: Uint8Array[];
  got: number;
}

interface PortState {
  /** Bytes given to this peer. */
  taken: number;
  waiting: number;
  /** Files this peer asked for that are queued or going out. */
  active: Set<string>;
  cancelled: Set<string>;
  incoming: Map<number, Incoming>;
  nextId: number;
}

interface Job {
  port: PeerPort;
  file: string;
  place: string;
  expect: string;
}

export class PeerFiles {
  readonly stats = { sent: 0, sentBytes: 0, got: 0, gotBytes: 0, refused: 0, bad: 0 };
  private ports = new Map<PeerPort, PortState>();
  private wants = new Map<string, Want>();
  /** Files this page itself asked the network for, by the world it was in (the last few worlds). */
  private asked = new Map<string, Set<string>>();
  private ownHash = new Map<string, string>();
  private queue: Job[] = [];
  private sending = 0;
  private headWaitMs: number;
  private queueWaitMs: number;
  private busyRetryMs: number;
  private stallMs: number;
  private maxPerPeer: number;
  private askAfterMs: number;

  private deps: PeerDeps;

  constructor(deps: PeerDeps, opts: PeerOptions = {}) {
    this.deps = deps;
    this.headWaitMs = opts.headWaitMs ?? 4000;
    this.queueWaitMs = opts.queueWaitMs ?? 120_000;
    this.busyRetryMs = opts.busyRetryMs ?? 2000;
    this.stallMs = opts.stallMs ?? 8000;
    this.maxPerPeer = opts.maxPerPeer ?? PEER_MAX_PER_PEER;
    this.askAfterMs = opts.askAfterMs ?? 0;
  }

  /** Is there anyone to ask? */
  get peers(): number {
    return this.ports.size;
  }

  // ── links ──

  addPort(port: PeerPort): void {
    if (this.ports.has(port)) return;
    this.ports.set(port, { taken: 0, waiting: 0, active: new Set(), cancelled: new Set(), incoming: new Map(), nextId: 1 });
    for (const w of [...this.wants.values()]) this.pump(w);
  }

  removePort(port: PeerPort): void {
    if (!this.ports.delete(port)) return;
    this.queue = this.queue.filter((j) => j.port !== port);
    for (const w of [...this.wants.values()]) {
      if (w.current === port) this.passOver(w);
    }
  }

  // ── this page loads a file ──

  /** This page asked the network for `file` where it is now: the only files it will give a peer. */
  note(file: string): void {
    if (!PEER_FILE.test(file)) return;
    const place = this.deps.place();
    if (place === null) return;
    let here = this.asked.get(place);
    if (!here) {
      if (this.asked.size >= ASKED_PLACES) this.asked.delete(this.asked.keys().next().value as string);
      this.asked.set(place, (here = new Set()));
    }
    here.add(file);
  }

  /** Ask the peers for a file this page is loading. Null where it can't come from a peer. */
  want(file: string): PeerWant | null {
    if (!PEER_FILE.test(file)) return null;
    const place = this.deps.place();
    if (place === null) return null;
    let w = this.wants.get(file);
    if (w && w.place !== place) {
      this.finish(w); // asked for somewhere this page has left
      w = undefined;
    }
    if (!w) {
      let resolve!: (b: Uint8Array) => void;
      let giveUp!: () => void;
      const bytes = new Promise<Uint8Array>((r) => (resolve = r));
      const gaveUp = new Promise<void>((r) => (giveUp = r));
      w = { file, place, expect: undefined, tried: new Set(), current: null, timer: null, notBefore: Date.now() + this.askAfterMs, held: false, done: false, refs: 0, bytes, gaveUp, resolve, giveUp };
      this.wants.set(file, w);
    }
    const want = w;
    want.refs++;
    let released = false;
    this.pump(want);
    return {
      bytes: want.bytes,
      gaveUp: want.gaveUp,
      cancel: () => {
        if (released) return;
        released = true;
        if (--want.refs <= 0) this.cancel(want);
      },
    };
  }

  private cancel(w: Want): void {
    if (w.done) return;
    const port = w.current;
    this.finish(w);
    if (port && this.ports.has(port)) {
      this.dropIncoming(port, w.file);
      port.text(JSON.stringify({ t: "cancel", f: w.file }));
    }
  }

  private finish(w: Want): void {
    w.done = true;
    if (w.timer) clearTimeout(w.timer);
    w.timer = null;
    w.current = null;
    if (this.wants.get(w.file) === w) this.wants.delete(w.file);
  }

  private dropIncoming(port: PeerPort, file: string): void {
    const st = this.ports.get(port);
    if (!st) return;
    for (const [id, inc] of st.incoming) if (inc.file === file) st.incoming.delete(id);
  }

  /** The peer being asked didn't deliver: on to the next. */
  private passOver(w: Want): void {
    if (w.done) return;
    if (w.timer) clearTimeout(w.timer);
    w.timer = null;
    const port = w.current;
    w.current = null;
    if (port) this.dropIncoming(port, w.file);
    this.pump(w);
  }

  private pump(w: Want): void {
    if (w.done || w.current) return;
    if (this.deps.place() !== w.place) {
      w.giveUp(); // the page left that world: a peer would refuse, and rightly
      return this.finish(w);
    }
    if (this.ports.size === 0) return; // nobody yet: addPort comes back here
    const wait = w.notBefore - Date.now();
    if (wait > 0) {
      if (!w.held) {
        w.held = true;
        setTimeout(() => this.pump(w), wait);
      }
      return;
    }
    if (w.expect === null) return; // being looked up
    if (w.expect === undefined) {
      w.expect = null;
      void this.deps
        .digest(w.file)
        .catch(() => null)
        .then((d) => {
          if (w.done) return;
          // No answer: the server won't serve this file (blocked, gone) or can't be reached, so no
          // peer's copy is taken. A sound is stored once, so any answer but its own name is wrong too.
          if (!d || !HEX64.test(d) || (!w.file.endsWith(".glb") && d !== w.file.slice(0, 64))) {
            w.giveUp();
            return this.finish(w);
          }
          w.expect = d;
          this.pump(w);
        });
      return;
    }
    let next: PeerPort | null = null;
    for (const p of this.ports.keys()) {
      if (!w.tried.has(p)) {
        next = p;
        break;
      }
    }
    if (!next) return w.giveUp(); // everyone here was asked; a later peer is still asked (addPort)
    w.tried.add(next);
    w.current = next;
    this.ask(w, next);
  }

  private ask(w: Want, port: PeerPort): void {
    this.arm(w, port, this.headWaitMs);
    port.text(JSON.stringify({ t: "want", w: w.place, f: w.file, d: w.expect }));
  }

  // ── messages from a peer ──

  onText(port: PeerPort, message: string): void {
    const st = this.ports.get(port);
    if (!st || message.length > 512) return;
    let m: { t?: unknown; w?: unknown; f?: unknown; d?: unknown; id?: unknown; n?: unknown };
    try {
      m = JSON.parse(message);
    } catch {
      return;
    }
    const f = m.f;
    if (typeof f !== "string" || !PEER_FILE.test(f)) return;
    if (m.t === "want") return this.onWant(port, st, f, m.w, m.d);
    if (m.t === "cancel") {
      if (st.active.has(f)) st.cancelled.add(f);
      return;
    }
    const w = this.wants.get(f);
    if (m.t === "miss") {
      if (w && w.current === port) this.passOver(w);
      return;
    }
    // The file is in the peer's queue behind others (it sends two at a time). Without this word a
    // world's third model and on were given up after headWaitMs whenever the first two took longer.
    // The network load goes on meanwhile, so a long wait costs nothing.
    if (m.t === "wait") {
      if (w && w.current === port) this.arm(w, port, this.queueWaitMs);
      return;
    }
    // The peer's queue is full (a world of many models): it may have the file, so it is asked
    // again shortly, where a "miss" would have crossed it off.
    if (m.t === "busy") {
      if (!w || w.current !== port) return;
      if (w.timer) clearTimeout(w.timer);
      w.timer = setTimeout(() => {
        if (w.done || w.current !== port || !this.ports.has(port)) return;
        if (this.deps.place() !== w.place) return this.passOver(w);
        this.ask(w, port);
      }, this.busyRetryMs);
      return;
    }
    if (m.t === "head") {
      const ok =
        w && w.current === port && typeof m.id === "number" && Number.isInteger(m.id) && m.id >= 0 && m.id <= 0xffffffff &&
        typeof m.n === "number" && Number.isInteger(m.n) && m.n > 0 && m.n <= PEER_MAX_FILE &&
        st.incoming.size < MAX_INCOMING && !st.incoming.has(m.id);
      if (!ok) {
        port.text(JSON.stringify({ t: "cancel", f }));
        if (w && w.current === port) this.passOver(w);
        return;
      }
      st.incoming.set(m.id as number, { file: f, size: m.n as number, parts: [], got: 0 });
      this.arm(w!, port, this.stallMs);
    }
  }

  private arm(w: Want, port: PeerPort, ms: number): void {
    if (w.timer) clearTimeout(w.timer);
    w.timer = setTimeout(() => {
      if (w.current !== port) return;
      if (this.ports.has(port)) port.text(JSON.stringify({ t: "cancel", f: w.file }));
      this.passOver(w);
    }, ms);
  }

  onBytes(port: PeerPort, frame: Uint8Array): void {
    const st = this.ports.get(port);
    if (!st || frame.length <= HEADER) return;
    const v = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const id = v.getUint32(0);
    const inc = st.incoming.get(id);
    if (!inc) return; // cancelled, or never announced
    const w = this.wants.get(inc.file);
    if (!w || w.current !== port) {
      st.incoming.delete(id);
      return;
    }
    const data = frame.subarray(HEADER);
    if (v.getUint32(4) !== inc.got || inc.got + data.length > inc.size) {
      // Out of order or too long: not a transfer we can trust the shape of
      port.text(JSON.stringify({ t: "cancel", f: inc.file }));
      return this.passOver(w);
    }
    inc.parts.push(data.slice());
    inc.got += data.length;
    if (inc.got < inc.size) return this.arm(w, port, this.stallMs);
    st.incoming.delete(id);
    if (w.timer) clearTimeout(w.timer);
    w.timer = null;
    const whole = new Uint8Array(inc.size);
    let at = 0;
    for (const part of inc.parts) {
      whole.set(part, at);
      at += part.length;
    }
    void this.deps
      .sha256(whole)
      .catch(() => "")
      .then((h) => {
        if (w.done) return;
        if (h !== w.expect) {
          this.stats.bad++; // not the file the server (or the name) says it is: thrown away
          return this.passOver(w);
        }
        this.finish(w);
        this.stats.got++;
        this.stats.gotBytes += whole.length;
        w.resolve(whole);
      });
  }

  // ── giving a file to a peer ──

  private onWant(port: PeerPort, st: PortState, file: string, world: unknown, expect: unknown): void {
    const place = this.deps.place();
    const ok =
      typeof world === "string" && typeof expect === "string" && HEX64.test(expect) &&
      place !== null && place === world && // the world we are both in, and not an 18+ one
      this.asked.get(world)?.has(file) === true && // something this page loaded here itself
      !st.active.has(file) && st.taken < this.maxPerPeer;
    if (!ok) {
      this.stats.refused++;
      return port.text(JSON.stringify({ t: "miss", f: file }));
    }
    // Nothing wrong with the ask, only no room for it now. (A build from before "busy" ignores
    // the word and passes this phone over after its headWaitMs, as a "miss" made it do at once.)
    if (st.waiting >= MAX_WAITING) return port.text(JSON.stringify({ t: "busy", f: file }));
    st.waiting++;
    st.active.add(file);
    const job: Job = { port, file, place: world as string, expect: expect as string };
    this.queue.push(job);
    this.drain();
    if (this.queue.includes(job)) port.text(JSON.stringify({ t: "wait", f: file }));
  }

  private drain(): void {
    while (this.sending < MAX_SENDING && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.sending++;
      void this.give(job)
        .catch(() => {})
        .then(() => {
          this.sending--;
          const st = this.ports.get(job.port);
          if (st) {
            st.active.delete(job.file);
            st.cancelled.delete(job.file);
          }
          this.drain();
        });
    }
  }

  private async give(job: Job): Promise<void> {
    const { port, file } = job;
    const st = this.ports.get(port);
    if (!st) return;
    st.waiting--;
    const miss = () => {
      this.stats.refused++;
      if (this.ports.has(port)) port.text(JSON.stringify({ t: "miss", f: file }));
    };
    if (st.cancelled.has(file)) return;
    if (this.deps.place() !== job.place) return miss();
    const bytes = await this.deps.held(file).catch(() => null);
    if (!bytes || bytes.length === 0 || bytes.length > PEER_MAX_FILE) return miss();
    if (st.taken + bytes.length > this.maxPerPeer) return miss();
    const key = `${file}:${bytes.length}`;
    let own = this.ownHash.get(key);
    if (!own) {
      own = await this.deps.sha256(bytes);
      this.ownHash.set(key, own);
    }
    // Our copy isn't the one the peer was told to expect (an older web copy): it would throw it away
    if (own !== job.expect) return miss();
    if (!this.ports.has(port) || st.cancelled.has(file)) return;
    const id = st.nextId++ >>> 0;
    port.text(JSON.stringify({ t: "head", f: file, id, n: bytes.length }));
    st.taken += bytes.length; // counted when it starts, so a peer can't run many past the cap at once
    const step = PEER_CHUNK - HEADER;
    for (let off = 0; off < bytes.length; off += step) {
      if (!this.ports.has(port) || st.cancelled.has(file)) return;
      const data = bytes.subarray(off, off + step);
      const frame = new Uint8Array(HEADER + data.length);
      const v = new DataView(frame.buffer);
      v.setUint32(0, id);
      v.setUint32(4, off);
      frame.set(data, HEADER);
      await port.bytes(frame);
    }
    this.stats.sent++;
    this.stats.sentBytes += bytes.length;
  }
}
