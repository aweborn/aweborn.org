import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PeerFiles, PEER_CHUNK, type PeerDeps, type PeerPort } from "./peer-files.ts";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const bytesOf = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 0xff);
/** A model's name is the hash of its original, so it says nothing about the bytes phones pass around. */
const MODEL = "a".repeat(64) + ".glb";
const OTHER = "b".repeat(64) + ".glb";

interface Node {
  files: PeerFiles;
  held: Map<string, Uint8Array>;
  digests: Map<string, string>;
  place: { at: string | null };
  digestCalls: number;
}

function node(opts: ConstructorParameters<typeof PeerFiles>[1] = { headWaitMs: 60, stallMs: 80 }): Node {
  const n: Node = { files: null as unknown as PeerFiles, held: new Map(), digests: new Map(), place: { at: "w1" }, digestCalls: 0 };
  const deps: PeerDeps = {
    sha256: async (b) => sha(b),
    held: async (f) => n.held.get(f) ?? null,
    digest: async (f) => {
      n.digestCalls++;
      return n.digests.get(f) ?? null;
    },
    place: () => n.place.at,
  };
  n.files = new PeerFiles(deps, opts);
  return n;
}

interface Wire {
  a: PeerPort;
  b: PeerPort;
  /** Texts as they went by: "a>…" from a, "b>…" from b. */
  log: string[];
  cut(): void;
  slow: number;
  /** Extra time each chunk of a file takes (the small messages don't). */
  slowBytes: number;
}

/** Join two pages the way a link's file channel does. Messages arrive in order, a moment later. */
function wire(x: PeerFiles, y: PeerFiles): Wire {
  let open = true;
  const w: Wire = { a: null as unknown as PeerPort, b: null as unknown as PeerPort, log: [], cut: () => {}, slow: 0, slowBytes: 0 };
  let chain: Promise<void> = Promise.resolve();
  const later = (fn: () => void, extra = 0) => {
    chain = chain.then(() => (w.slow + extra ? tick(w.slow + extra) : undefined)).then(() => { if (open) fn(); });
    return chain;
  };
  w.a = {
    text: (m) => { w.log.push("a>" + m); void later(() => y.onText(w.b, m)); },
    bytes: (f) => (open ? later(() => y.onBytes(w.b, f.slice()), w.slowBytes) : Promise.reject(new Error("closed"))),
  };
  w.b = {
    text: (m) => { w.log.push("b>" + m); void later(() => x.onText(w.a, m)); },
    bytes: (f) => (open ? later(() => x.onBytes(w.a, f.slice()), w.slowBytes) : Promise.reject(new Error("closed"))),
  };
  w.cut = () => {
    open = false;
    x.removePort(w.a);
    y.removePort(w.b);
  };
  x.addPort(w.a);
  y.addPort(w.b);
  return w;
}

/**
 * A promise's value, or "pending" if it hasn't one after `ms`. The default is long on purpose:
 * it only bounds a test that is failing. (At 400 ms a busy CI runner once called a transfer
 * "pending" that was merely slow.) Tests that expect "pending" pass a short wait of their own.
 */
const settled = async <T>(p: Promise<T>, ms = 5000): Promise<T | "pending"> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"pending">((r) => (timer = setTimeout(() => r("pending"), ms)));
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
};

test("a model comes from the phone that loaded it, checked against the server's hash", async () => {
  const host = node(), joiner = node();
  const copy = bytesOf(3 * PEER_CHUNK + 777);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  wire(joiner.files, host.files);
  const want = joiner.files.want(MODEL)!;
  assert.deepEqual(await settled(want.bytes), copy);
  assert.equal(joiner.files.stats.got, 1);
  assert.equal(joiner.files.stats.gotBytes, copy.length);
  assert.equal(host.files.stats.sent, 1);
  assert.equal(host.files.stats.sentBytes, copy.length);
});

test("a sound comes the same way; the server's answer for it is its own name", async () => {
  const host = node(), joiner = node();
  const clip = bytesOf(5000, 7);
  const name = sha(clip) + ".mp3";
  host.held.set(name, clip);
  host.files.note(name);
  joiner.digests.set(name, sha(clip));
  wire(joiner.files, host.files);
  assert.deepEqual(await settled(joiner.files.want(name)!.bytes), clip);
  assert.equal(joiner.digestCalls, 1);
});

test("a sound the server has stopped serving is not taken from a peer that still has it", async () => {
  const host = node(), joiner = node();
  const clip = bytesOf(5000, 7);
  const name = sha(clip) + ".wav";
  host.held.set(name, clip);
  host.files.note(name);
  const w = wire(joiner.files, host.files);
  // Blocked: the server gives no answer
  const blocked = joiner.files.want(name)!;
  assert.equal(await settled(blocked.gaveUp), undefined);
  assert.equal(await settled(blocked.bytes, 30), "pending");
  assert.equal(w.log.length, 0);
  // An answer that isn't the sound's own name is no answer either
  joiner.digests.set(name, "d".repeat(64));
  const odd = joiner.files.want(name)!;
  assert.equal(await settled(odd.gaveUp), undefined);
  assert.equal(w.log.length, 0);
  assert.equal(host.files.stats.sent, 0);
});

test("a sound whose bytes don't match its name is thrown away", async () => {
  const host = node(), joiner = node();
  const name = "c".repeat(64) + ".wav";
  host.held.set(name, bytesOf(4000));
  host.files.note(name);
  joiner.digests.set(name, "c".repeat(64));
  wire(joiner.files, host.files);
  const want = joiner.files.want(name)!;
  // The honest host notices its own copy isn't what the name says and declines
  await settled(want.gaveUp);
  assert.equal(await settled(want.bytes, 50), "pending");
  assert.equal(host.files.stats.sent, 0);
});

test("with no hash from the server, no peer is asked", async () => {
  const host = node(), joiner = node();
  host.held.set(MODEL, bytesOf(100));
  host.files.note(MODEL);
  const w = wire(joiner.files, host.files);
  const want = joiner.files.want(MODEL)!;
  assert.equal(await settled(want.gaveUp), undefined);
  assert.equal(await settled(want.bytes, 50), "pending");
  assert.equal(w.log.length, 0);
});

test("a peer that sends other bytes is caught by the hash", async () => {
  const joiner = node();
  const real = bytesOf(2000), fake = bytesOf(2000, 9);
  joiner.digests.set(MODEL, sha(real));
  // A peer that answers every want with bytes of its own choosing
  const liar: PeerPort = {
    text: (m) => {
      const msg = JSON.parse(m);
      if (msg.t !== "want") return;
      queueMicrotask(() => {
        joiner.files.onText(liar, JSON.stringify({ t: "head", f: msg.f, id: 5, n: fake.length }));
        const frame = new Uint8Array(8 + fake.length);
        new DataView(frame.buffer).setUint32(0, 5);
        frame.set(fake, 8);
        joiner.files.onBytes(liar, frame);
      });
    },
    bytes: async () => {},
  };
  joiner.files.addPort(liar);
  const want = joiner.files.want(MODEL)!;
  assert.equal(await settled(want.gaveUp), undefined);
  assert.equal(await settled(want.bytes, 50), "pending");
  assert.equal(joiner.files.stats.bad, 1);
  assert.equal(joiner.files.stats.got, 0);
});

test("a phone gives only what it loaded itself, in the world both are in", async () => {
  const copy = bytesOf(900);
  const cases: [string, (host: Node, joiner: Node) => void][] = [
    ["held but never loaded by this page", (h) => { h.held.set(MODEL, copy); }],
    ["loaded in another world", (h) => { h.held.set(MODEL, copy); h.place.at = "w2"; h.files.note(MODEL); h.place.at = "w1"; }],
    ["the host has moved to another world", (h) => { h.held.set(MODEL, copy); h.files.note(MODEL); h.place.at = "w2"; }],
    ["the host is in an 18+ world", (h) => { h.held.set(MODEL, copy); h.files.note(MODEL); h.place.at = null; }],
    ["loaded, but the cache no longer has it", (h) => { h.files.note(MODEL); }],
  ];
  for (const [name, arrange] of cases) {
    const host = node(), joiner = node();
    joiner.digests.set(MODEL, sha(copy));
    arrange(host, joiner);
    wire(joiner.files, host.files);
    const want = joiner.files.want(MODEL)!;
    assert.equal(await settled(want.gaveUp), undefined, name);
    assert.equal(await settled(want.bytes, 30), "pending", name);
    assert.equal(host.files.stats.sent, 0, name);
    assert.equal(host.files.stats.refused, 1, name);
  }
});

test("a world the page comes back to still has its files to give", async () => {
  const host = node(), joiner = node();
  const copy = bytesOf(1200);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  host.place.at = "";
  host.files.note(OTHER); // something loaded out in space
  host.place.at = "w1";
  joiner.digests.set(MODEL, sha(copy));
  wire(joiner.files, host.files);
  assert.deepEqual(await settled(joiner.files.want(MODEL)!.bytes), copy);
});

test("nothing is asked for from inside an 18+ world", () => {
  const joiner = node();
  joiner.place.at = null;
  assert.equal(joiner.files.want(MODEL), null);
  assert.equal(joiner.files.want("not-a-file.glb"), null);
});

test("the next peer is asked when the first doesn't have it", async () => {
  const empty = node(), host = node(), joiner = node();
  const copy = bytesOf(2 * PEER_CHUNK);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  const first = wire(joiner.files, empty.files);
  wire(joiner.files, host.files);
  assert.deepEqual(await settled(joiner.files.want(MODEL)!.bytes), copy);
  assert.ok(first.log.some((l) => l.startsWith("b>") && l.includes('"miss"')));
});

test("a peer that never answers is passed over", async () => {
  const host = node(), joiner = node({ headWaitMs: 30, stallMs: 30 });
  const copy = bytesOf(700);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  const silent: PeerPort = { text: () => {}, bytes: async () => {} };
  joiner.files.addPort(silent);
  wire(joiner.files, host.files);
  assert.deepEqual(await settled(joiner.files.want(MODEL)!.bytes), copy);
});

test("a peer that joins later is asked for what is still loading", async () => {
  const host = node(), joiner = node();
  const copy = bytesOf(700);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  const want = joiner.files.want(MODEL)!; // the load starts before any link is open
  assert.equal(await settled(want.bytes, 20), "pending");
  assert.equal(joiner.digestCalls, 0); // and the server isn't asked while there's nobody to take it from
  wire(joiner.files, host.files);
  assert.deepEqual(await settled(want.bytes), copy);
});

test("when the network wins, the peer is told to stop", async () => {
  const host = node(), joiner = node();
  const copy = bytesOf(40 * PEER_CHUNK);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  const w = wire(joiner.files, host.files);
  w.slow = 2;
  const want = joiner.files.want(MODEL)!;
  await tick(30);
  want.cancel();
  await tick(250);
  assert.equal(host.files.stats.sent, 0);
  assert.ok(w.log.some((l) => l.startsWith("a>") && l.includes('"cancel"')));
  assert.equal(await settled(want.bytes, 20), "pending");
});

test("two loads of one file share one ask, and one letting go doesn't stop the other", async () => {
  const host = node(), joiner = node();
  const copy = bytesOf(6 * PEER_CHUNK);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  const w = wire(joiner.files, host.files);
  const one = joiner.files.want(MODEL)!, two = joiner.files.want(MODEL)!;
  one.cancel();
  one.cancel();
  assert.deepEqual(await settled(two.bytes), copy);
  assert.equal(w.log.filter((l) => l.includes('"want"')).length, 1);
});

/** "pending", or a short name for the bytes (a failed comparison of two big arrays prints both). */
const got = async (p: Promise<Uint8Array>): Promise<string> => {
  const v = await settled(p);
  return v === "pending" ? v : sha(v);
};

test("a world's later models wait their turn in the peer's queue and are not given up", async () => {
  // Two files go out at a time. The third and on used to be passed over when the first two took
  // longer than headWaitMs, which on a real link they do
  const host = node(), joiner = node({ headWaitMs: 250, stallMs: 5000 });
  const names = [1, 2, 3, 4, 5].map((n) => String(n).repeat(64) + ".glb");
  const copies = names.map((_, i) => bytesOf(8 * PEER_CHUNK - 100 + i, i + 1));
  names.forEach((f, i) => {
    host.held.set(f, copies[i]);
    host.files.note(f);
    joiner.digests.set(f, sha(copies[i]));
  });
  const link = wire(joiner.files, host.files);
  link.slowBytes = 20; // 16 chunks at 20 ms: the first two files alone take longer than headWaitMs
  const wants = names.map((f) => joiner.files.want(f)!);
  for (let i = 0; i < names.length; i++) assert.equal(await got(wants[i].bytes), sha(copies[i]), `model ${i + 1}`);
  assert.equal(host.files.stats.sent, 5);
  assert.equal(link.log.filter((l) => l.startsWith("b>") && l.includes('"wait"')).length, 3);
  assert.ok(!link.log.some((l) => l.startsWith("a>") && l.includes('"cancel"')), "nothing was given up on");
});

test("a peer that says wait and then goes quiet is still passed over in the end", async () => {
  const joiner = node({ headWaitMs: 30, queueWaitMs: 60, stallMs: 30 });
  joiner.digests.set(MODEL, sha(bytesOf(700)));
  const said: string[] = [];
  const stuck: PeerPort = { text: (m) => void said.push(m), bytes: async () => {} };
  joiner.files.addPort(stuck);
  const want = joiner.files.want(MODEL)!;
  await tick(10);
  joiner.files.onText(stuck, JSON.stringify({ t: "wait", f: MODEL }));
  assert.equal(await settled(want.gaveUp, 45), "pending", "still waiting after headWaitMs");
  assert.equal(await settled(want.gaveUp), undefined);
  assert.ok(said.some((m) => m.includes('"cancel"')));
});

test("a peer whose queue is full is asked again, not crossed off", async () => {
  const host = node(), joiner = node({ headWaitMs: 2000, stallMs: 2000, busyRetryMs: 15 });
  const names = Array.from({ length: 30 }, (_, n) => n.toString(16).padStart(2, "0").repeat(32) + ".glb");
  const copies = names.map((_, i) => bytesOf(900 + i, i));
  names.forEach((f, i) => {
    host.held.set(f, copies[i]);
    host.files.note(f);
    joiner.digests.set(f, sha(copies[i]));
  });
  const link = wire(joiner.files, host.files);
  const wants = names.map((f) => joiner.files.want(f)!);
  for (let i = 0; i < names.length; i++) assert.equal(await got(wants[i].bytes), sha(copies[i]), `model ${i + 1}`);
  assert.ok(link.log.some((l) => l.startsWith("b>") && l.includes('"busy"')), "the queue did fill");
  assert.equal(host.files.stats.sent, 30);
  assert.equal(host.files.stats.refused, 0);
});

test("one peer can take only so much", async () => {
  const host = node({ maxPerPeer: 3000 }), joiner = node();
  const one = bytesOf(2000), two = bytesOf(2000, 4);
  host.held.set(MODEL, one);
  host.held.set(OTHER, two);
  host.files.note(MODEL);
  host.files.note(OTHER);
  joiner.digests.set(MODEL, sha(one));
  joiner.digests.set(OTHER, sha(two));
  wire(joiner.files, host.files);
  assert.deepEqual(await settled(joiner.files.want(MODEL)!.bytes), one);
  const second = joiner.files.want(OTHER)!;
  assert.equal(await settled(second.gaveUp), undefined);
  assert.equal(await settled(second.bytes, 30), "pending");
  assert.equal(host.files.stats.sent, 1);
});

test("bytes out of order, a file never asked for and an impossible size are refused", async () => {
  const joiner = node();
  joiner.digests.set(MODEL, sha(bytesOf(100)));
  const sent: string[] = [];
  const odd: PeerPort = { text: (m) => void sent.push(m), bytes: async () => {} };
  joiner.files.addPort(odd);
  // Never asked for
  joiner.files.onText(odd, JSON.stringify({ t: "head", f: OTHER, id: 1, n: 10 }));
  assert.ok(sent.at(-1)!.includes('"cancel"'));
  const want = joiner.files.want(MODEL)!;
  await tick(5);
  // Far too big
  joiner.files.onText(odd, JSON.stringify({ t: "head", f: MODEL, id: 2, n: 1e12 }));
  assert.equal(await settled(want.gaveUp), undefined);
  // Asked again of a second odd peer: a chunk that doesn't start where the last one ended
  const odd2: PeerPort = { text: () => {}, bytes: async () => {} };
  joiner.files.addPort(odd2);
  await tick(5);
  joiner.files.onText(odd2, JSON.stringify({ t: "head", f: MODEL, id: 3, n: 100 }));
  const frame = new Uint8Array(8 + 50);
  const v = new DataView(frame.buffer);
  v.setUint32(0, 3);
  v.setUint32(4, 50);
  joiner.files.onBytes(odd2, frame);
  assert.equal(await settled(want.bytes, 30), "pending");
  assert.equal(joiner.files.stats.got, 0);
  // Junk
  joiner.files.onText(odd2, "not json");
  joiner.files.onText(odd2, JSON.stringify({ t: "want", f: "../../etc/passwd", w: "w1", d: "x" }));
  joiner.files.onBytes(odd2, new Uint8Array(3));
  want.cancel();
});

test("a link that closes mid-transfer gives way to the next peer", async () => {
  const flaky = node(), host = node(), joiner = node();
  const copy = bytesOf(30 * PEER_CHUNK);
  for (const h of [flaky, host]) {
    h.held.set(MODEL, copy);
    h.files.note(MODEL);
  }
  joiner.digests.set(MODEL, sha(copy));
  const first = wire(joiner.files, flaky.files);
  first.slow = 2;
  const want = joiner.files.want(MODEL)!;
  await tick(30);
  wire(joiner.files, host.files);
  first.cut();
  assert.deepEqual(await settled(want.bytes, 2000), copy);
});

test("a load that is over at once asks nobody: not a peer, not the server", async () => {
  const host = node(), joiner = node({ askAfterMs: 60 });
  const copy = bytesOf(900);
  host.held.set(MODEL, copy);
  host.files.note(MODEL);
  joiner.digests.set(MODEL, sha(copy));
  const w = wire(joiner.files, host.files);
  const quick = joiner.files.want(MODEL)!;
  quick.cancel(); // its own cache answered before the wait was over
  await tick(150);
  assert.equal(joiner.digestCalls, 0);
  assert.equal(w.log.length, 0);
  // A load that is still running after that does ask
  const slow = joiner.files.want(MODEL)!;
  assert.deepEqual(await settled(slow.bytes), copy);
});
