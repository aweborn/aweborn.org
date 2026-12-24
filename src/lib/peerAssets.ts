/**
 * Files from a nearby phone, the browser side (Phase 06 → Assets from a nearby device;
 * Alex, 2026-12-23: automatic, for the world both phones are in).
 *
 * The protocol and its rules are in shared/peer-files.ts. This file gives it:
 *   - the link: mesh.ts opens a second data channel on every mesh link and hands it over
 *     as a port once both ends have said they speak this (old builds never do);
 *   - this device's own copies: the service worker's asset cache (public/sw.js);
 *   - the server's word on what a file must hash to (`/assets/<file>?digest=1`): asked before
 *     any peer is, so a file the server no longer serves is never taken from a phone that still has it;
 *   - the loads themselves. Models are loaded by three.js, which calls `fetch` itself, so
 *     the only place to stand between a load and the network is `window.fetch`. It is
 *     wrapped for one kind of address only (`<sync>/assets/<sha256>.glb|mp3|wav`); every
 *     other request goes straight through, and so does this kind when nobody is nearby.
 *
 * A load always goes to the network at once, as before. A nearby phone only ever wins a
 * race: if its checked copy arrives first the network request is dropped, and if it
 * doesn't, nothing was waited for.
 */
import { PeerFiles, PEER_FILE, type PeerPort, type PeerWant } from "@aweborn/shared/peer-files";
import { isAdultWorld } from "@aweborn/shared/crdt-schema";
import { useUniverseStore } from "../stores/universeStore";
import { AUTH_URL } from "./player";

/** The service worker's cache of models and sounds (public/sw.js). */
const ASSET_CACHE = "aweborn-assets-v1";
const ASSETS_AT = `${AUTH_URL}/assets/`;
const TYPES: Record<string, string> = { glb: "model/gltf-binary", mp3: "audio/mpeg", wav: "audio/wav" };
/** The network failed outright: how long a nearby phone gets to hand the file over instead. */
const NET_DOWN_WAIT_MS = 10_000;
const DIGEST_MS = 10_000;
const DIGEST_KEEP_MS = 5 * 60 * 1000;
/** A file this device already has comes back in a few milliseconds: only a load still running after this asks a peer. */
const ASK_AFTER_MS = 150;

/** The real `fetch` (the wrapper below calls it; so does everything here). */
let net: typeof fetch = (input, init) => fetch(input, init);

/** "" in space, the world's id inside a world, null where nothing passes between phones (18+ worlds). */
function place(): string | null {
  const { activeWorldId, worlds } = useUniverseStore.getState();
  if (!activeWorldId) return "";
  return isAdultWorld(worlds.get(activeWorldId)) ? null : activeWorldId;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  let hex = "";
  for (const b of d) hex += b.toString(16).padStart(2, "0");
  return hex;
}

async function held(file: string): Promise<Uint8Array | null> {
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(ASSETS_AT + file, { ignoreSearch: true });
  return hit?.ok ? new Uint8Array(await hit.arrayBuffer()) : null;
}

/** The server's answers, kept a few minutes: long enough for one visit's loads, short enough that a block is soon felt. */
const digests = new Map<string, { until: number; answer: Promise<string | null> }>();
async function askDigest(file: string): Promise<string | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), DIGEST_MS);
  try {
    const res = await net(`${ASSETS_AT}${file}?digest=1`, { signal: ac.signal });
    const h = res.ok ? ((await res.json()) as { sha256?: unknown }).sha256 : null;
    return typeof h === "string" ? h : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function digest(file: string): Promise<string | null> {
  const hit = digests.get(file);
  if (hit && hit.until > Date.now()) return hit.answer;
  const answer = askDigest(file);
  if (digests.size > 2000) digests.clear();
  digests.set(file, { until: Date.now() + DIGEST_KEEP_MS, answer });
  // No answer isn't remembered: the next load of the file asks again
  void answer.then((h) => {
    if (!h && digests.get(file)?.answer === answer) digests.delete(file);
  });
  return answer;
}

/** The one protocol instance of this page (the rig reads its `stats`). */
export const peerFiles = new PeerFiles({ sha256, held, digest, place }, { askAfterMs: ASK_AFTER_MS });

// ── mesh.ts: links come and go ──

let linking: () => boolean = () => false;
/** mesh.ts says whether a link is being set up right now (the server has introduced someone). */
export function setPeerLinkingProbe(probe: () => boolean): void {
  linking = probe;
}
export const addPeerPort = (port: PeerPort): void => peerFiles.addPort(port);
export const removePeerPort = (port: PeerPort): void => peerFiles.removePort(port);

/** Could a nearby phone hand a file over? */
const likely = (): boolean => peerFiles.peers > 0 || linking();

/**
 * Stepping into a world is when the server introduces the phones on one network
 * (server/sync-service/src/mesh-intro.ts), and on a quick connection the world's first loads
 * can have their answer from the network before that introduction is here. Such a load then
 * went on alone, and a phone that linked two seconds later was never asked for it (measured
 * 2026-12-23, scripts/verify/rig/time-nearby.mjs: on a good connection the newcomer got its
 * models from the phone beside it in one run of three). So for this long after stepping into
 * a world, a load is held open for a phone that may be about to link.
 */
const INTRO_WAIT_MS = 10_000;
let steppedInAt = 0;
const mayBeIntroduced = (): boolean => !!place() && Date.now() - steppedInAt < INTRO_WAIT_MS && navigator.onLine !== false;

/** Can this browser take part at all? (WebCrypto needs https or localhost.) */
export const peerFilesSupported = (): boolean =>
  typeof window !== "undefined" && typeof RTCPeerConnection !== "undefined" && !!globalThis.crypto?.subtle;

// ── the loads ──

/** The file a request is for, if it is one a nearby phone could supply. */
function fileOf(input: RequestInfo | URL, init?: RequestInit): string | null {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(ASSETS_AT)) return null;
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (method.toUpperCase() !== "GET") return null;
  const q = url.indexOf("?");
  const file = url.slice(ASSETS_AT.length, q < 0 ? undefined : q);
  if (!PEER_FILE.test(file) || (q >= 0 && /[?&]digest=1(&|$)/.test(url.slice(q)))) return null;
  return file;
}

const sleep = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

function keep(url: string, bytes: Uint8Array, type: string): void {
  if (typeof caches === "undefined") return;
  void caches
    .open(ASSET_CACHE)
    .then((c) => c.put(url, new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { "Content-Type": type, "Content-Length": String(bytes.length) } })))
    .catch(() => {});
}

function fromBytes(bytes: Uint8Array, type: string, status = 200, statusText = ""): Response {
  return new Response(bytes as Uint8Array<ArrayBuffer>, { status, statusText, headers: { "Content-Type": type, "Content-Length": String(bytes.length) } });
}

async function load(file: string, want: PeerWant, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const type = TYPES[file.slice(file.lastIndexOf(".") + 1)] ?? "application/octet-stream";
  const outer = init?.signal ?? (input instanceof Request ? input.signal : null);
  const ac = new AbortController();
  if (outer?.aborted) ac.abort(outer.reason);
  else outer?.addEventListener("abort", () => ac.abort(outer.reason), { once: true });
  const peer = want.bytes.then((bytes) => ({ bytes }));
  /** The network gave out: a nearby phone that may still hand the file over gets a moment. */
  const peerOrThrow = async (err: unknown): Promise<Response> => {
    if (ac.signal.aborted || !likely()) throw err;
    const bytes = await Promise.race([want.bytes, want.gaveUp.then(() => null), sleep(NET_DOWN_WAIT_MS)]);
    if (!bytes || ac.signal.aborted) throw err;
    keep(url, bytes, type);
    return fromBytes(bytes, type);
  };
  try {
    const request = input instanceof Request ? net(new Request(input, { signal: ac.signal })) : net(input, { ...init, signal: ac.signal });
    let first: { res: Response } | { bytes: Uint8Array };
    try {
      first = await Promise.race([request.then((res) => ({ res })), peer]);
    } catch (err) {
      return await peerOrThrow(err);
    }
    if ("bytes" in first) {
      ac.abort();
      request.catch(() => {});
      keep(url, first.bytes, type);
      return fromBytes(first.bytes, type);
    }
    const res = first.res;
    // Nobody nearby (or an error page): hand the response over as it is, still streaming
    if (!res.ok || !(likely() || mayBeIntroduced())) return res;
    // Someone nearby may have it. The headers are here but the bytes are not, and on a weak
    // signal they are the wait: whichever source finishes the file first is used.
    const body = res.arrayBuffer().then((buf) => ({ buf }));
    let second: { buf: ArrayBuffer } | { bytes: Uint8Array };
    try {
      second = await Promise.race([body, peer]);
    } catch (err) {
      return await peerOrThrow(err);
    }
    if ("bytes" in second) {
      ac.abort();
      body.catch(() => {});
      keep(url, second.bytes, type);
      return fromBytes(second.bytes, type);
    }
    const bytes = new Uint8Array(second.buf);
    // A first visit has no service worker in charge yet, so nothing kept this copy.
    // Keep it, so this phone can hand it to the next one.
    if (!navigator.serviceWorker?.controller) keep(url, bytes, type);
    return fromBytes(bytes, res.headers.get("Content-Type") ?? type, res.status, res.statusText);
  } finally {
    want.cancel(); // the load is settled one way or the other: a peer still sending is told to stop
  }
}

let installed = false;
/** main.tsx, once, before anything loads a model or a sound. */
export function installPeerAssets(): void {
  if (installed || !peerFilesSupported()) return;
  installed = true;
  net = window.fetch.bind(window);
  if (useUniverseStore.getState().activeWorldId) steppedInAt = Date.now();
  useUniverseStore.subscribe((s, prev) => {
    if (s.activeWorldId !== prev.activeWorldId) steppedInAt = Date.now();
  });
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let file: string | null = null;
    let want: PeerWant | null = null;
    try {
      file = fileOf(input, init);
      if (file) {
        peerFiles.note(file); // this page loaded it here: the only files it will give a peer
        want = peerFiles.want(file);
      }
    } catch {
      want = null; // whatever went wrong here, the load itself must not suffer for it
    }
    return file && want ? load(file, want, input, init) : net(input, init);
  };
}
