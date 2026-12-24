// How long a newcomer waits for a world's models, alone and with a phone nearby that
// already has them (Phase 06 → Assets from a nearby device; Alex, 2026-12-23: "Would it be
// faster to get some of those assets from a nearby aweborn.org connected device?").
// A measurement, not a check: it prints a table and passes if every run finished.
//
// One browser plants a world and places MODELS models of MODEL_KB each (the Library's web
// copies on the live site are 1 to 2 MB). Then a fresh browser steps in, once for each
// connection below, with the first browser still in the world; then the same again with
// the first browser gone. The newcomer's "internet" is a small server here that shares one
// link's speed between its requests, as a phone's connection does. The link between the two
// browsers is this machine's loopback, so read the "nearby" column as "a good local Wi-Fi".
//
//   node scripts/verify/rig/time-nearby.mjs            (about 6 minutes)
//   MODELS=5 MODEL_KB=1500 PROFILES=weak,3g,4g node scripts/verify/rig/time-nearby.mjs
import http from "node:http";
import { createHash } from "node:crypto";
import { launch, open, waitFor, sleep, savedPlayer, session, plantWorld, enterWorld, standAt, store, SYNC } from "./browser.mjs";

const MODELS = Number(process.env.MODELS ?? 5);
const MODEL_KB = Number(process.env.MODEL_KB ?? 1500);
// The same three connections as scripts/perf/first-load.mjs
const ALL = {
  weak: { name: "weak signal (400 kbit/s, 400 ms)", bps: 400_000 / 8, wait: 400 },
  "3g": { name: "slow mobile (1.6 Mbit/s, 150 ms)", bps: 1_600_000 / 8, wait: 150 },
  "4g": { name: "good mobile (9 Mbit/s, 60 ms)", bps: 9_000_000 / 8, wait: 60 },
};
const PROFILES = (process.env.PROFILES ?? "weak,3g,4g").split(",").map((k) => ALL[k]).filter(Boolean);
const sha = (b) => createHash("sha256").update(b).digest("hex");

/** A one-triangle model padded to the size of a real web copy. */
function glb(n) {
  const pos = Buffer.alloc(36);
  [[0, 0, 0], [1, 0, 0], [0, 1, 0]].forEach((p, i) => p.forEach((v, j) => pos.writeFloatLE(v, i * 12 + j * 4)));
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.2 + n / 20, 0.5, 0.2, 1] } }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
  }));
  const jsonPad = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat([pos, Buffer.alloc(MODEL_KB * 1000, n + 1)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jsonPad.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonPad.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, jsonPad, bh, bin]);
}
const files = Array.from({ length: MODELS }, (_, n) => ({ name: (n + 1).toString(16).repeat(64).slice(0, 64) + ".glb", bytes: glb(n) }));
const byName = Object.fromEntries(files.map((f) => [f.name, f.bytes]));

// ── The newcomer's internet: one link, its speed shared by the requests in flight ──
let link = null;          // { bps, wait } or null for "as fast as it goes"
const flowing = new Set(); // { res, bytes, off }
let netBytes = 0;
setInterval(() => {
  if (!link || flowing.size === 0) return;
  let budget = link.bps / 20;
  const each = Math.max(1, Math.floor(budget / flowing.size));
  for (const f of [...flowing]) {
    const n = Math.min(each, f.bytes.length - f.off, budget);
    f.res.write(f.bytes.subarray(f.off, f.off + n)); f.off += n; budget -= n; netBytes += n;
    if (f.off >= f.bytes.length) { flowing.delete(f); f.res.end(); }
  }
}, 50).unref();
const serve = (req, res) => {
  const u = new URL(req.url, "http://x");
  const m = /^\/(fast|slow)\/assets\/([a-f0-9]{64}\.glb)$/.exec(u.pathname);
  res.setHeader("Access-Control-Allow-Origin", "*");
  const bytes = m && byName[m[2]];
  if (!bytes) return void res.writeHead(404).end();
  const slow = m[1] === "slow" && link;
  const go = () => {
    if (u.searchParams.get("digest") === "1") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ sha256: sha(bytes), bytes: bytes.length }));
    res.writeHead(200, { "Content-Type": "model/gltf-binary", "Content-Length": bytes.length });
    if (!slow) return void res.end(bytes);
    const f = { res, bytes, off: 0 };
    flowing.add(f);
    res.on("close", () => flowing.delete(f));
  };
  slow ? setTimeout(go, link.wait) : go();
};
// Two servers, as on the live site: the files come from the CDN and the hashes from the
// game's own server. On one host, over HTTP/1.1, the browser's six connections would all be
// taken by downloads and the small hash requests would wait behind them.
const server = http.createServer(serve), hashServer = http.createServer(serve);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
await new Promise((r) => hashServer.listen(0, "127.0.0.1", r));
const NETPORT = server.address().port, HASHPORT = hashServer.address().port;
async function routeAssets(page, how) {
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.origin === SYNC && /^\/assets\/[a-f0-9]{64}\.glb$/.test(u.pathname)) {
      const port = u.searchParams.get("digest") === "1" ? HASHPORT : NETPORT;
      return req.continue({ url: `http://127.0.0.1:${port}/${how}${u.pathname}${u.search}` });
    }
    req.continue();
  });
}
const stats = (page) => page.evaluate(async () => ({ ...(await import("/src/lib/peerAssets.ts")).peerFiles.stats }));
const prepared = (page) => page.evaluate(async (names) => {
  const m = (await import("/src/stores/modelShapes.ts")).useModelShapes.getState().models;
  return names.filter((f) => !!m[f]).length;
}, files.map((f) => f.name));
const peers = (page) => store(page, "lib/mesh", "useMeshStore", (s) => s.peers);
const s1 = (ms) => (ms == null ? "  n/a " : (ms / 1000).toFixed(1).padStart(5) + " s");

const browser = await launch();
const rows = [];
let unfinished = 0;
try {
  const a = await open(browser, undefined, "phone");
  await waitFor(() => a.$(".touch-overlay"), 60000);
  await savedPlayer(a);
  await routeAssets(a, "fast");
  const world = await plantWorld(a, "Nearby Timing");
  await enterWorld(a, world);
  await a.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  await standAt(a, 0, 0.5, 0);
  // The rig runs no service worker, so the first browser's cache is filled by hand, as the
  // service worker fills it on a phone that has loaded these models before
  for (const f of files) {
    await a.evaluate(async (url, b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await (await caches.open("aweborn-assets-v1")).put(url, new Response(bin, { headers: { "Content-Type": "model/gltf-binary" } }));
    }, `${SYNC}/assets/${f.name}?v=2`, f.bytes.toString("base64"));
  }
  for (let n = 0; n < files.length; n++) {
    await a.evaluate(async (file, x) => {
      const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
      const me = (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId;
      return (await import("/src/stores/worldStore.ts")).placeModel(doc, file, "a rig triangle", { x, y: 0.5, z: 3 }, me);
    }, files[n].name, (n - files.length / 2) * 2);
  }
  if (!(await waitFor(async () => (await prepared(a)) === files.length, 90000))) throw new Error("the first browser never loaded its own models");

  /** One newcomer on one connection. Returns how long until every model was ready to draw. */
  async function newcomer(profile, nearby) {
    link = profile; netBytes = 0; flowing.clear();
    const ctx = await browser.createBrowserContext();
    try {
      const b = await open(browser, undefined, "phone", ctx);
      await waitFor(() => b.$(".touch-overlay"), 60000);
      await session(b);
      await routeAssets(b, "slow");
      const t0 = Date.now();
      await enterWorld(b, world, 0);
      let linkedAt = null, firstAt = null;
      const limit = (files.length * files[0].bytes.length) / profile.bps * 1000 * 1.6 + 60000;
      const done = await waitFor(async () => {
        if (linkedAt == null && (await peers(b)) > 0) linkedAt = Date.now() - t0;
        const n = await prepared(b);
        if (firstAt == null && n > 0) firstAt = Date.now() - t0;
        return n === files.length;
      }, limit, 100);
      const all = done ? Date.now() - t0 : null;
      if (!done) unfinished++;
      const st = await stats(b);
      return { linkedAt, firstAt, all, fromPeer: st.got, fromPeerBytes: st.gotBytes, netBytes, bad: st.bad };
    } finally { await ctx.close(); }
  }

  for (const p of PROFILES) rows.push({ p, near: await newcomer(p, true) });
  // The first browser leaves; the same newcomers, now with nobody to ask
  await a.close();
  await sleep(4000);
  for (const r of rows) r.alone = await newcomer(r.p, false);
} finally {
  await browser.close();
  server.close();
  hashServer.close();
}

const mb = (files.length * files[0].bytes.length / 1e6).toFixed(1);
console.log(`\nA world with ${MODELS} models, ${mb} MB in all. Time from stepping in until every model is ready to draw.\n`);
console.log("connection                        |  alone   | with a phone nearby that has them                          ");
console.log("                                  | all here | linked | first model | all here | from the phone | still downloaded");
for (const { p, near, alone } of rows) {
  console.log(`${p.name.padEnd(33)} | ${s1(alone?.all)}  | ${s1(near.linkedAt)} |   ${s1(near.firstAt)}   | ${s1(near.all)}  | ${String(near.fromPeer).padStart(2)} of ${MODELS}        | ${(near.netBytes / 1e6).toFixed(1)} MB` +
    (alone?.fromPeer || near.bad ? `   (!) alone got ${alone?.fromPeer} from a peer; bad ${near.bad}` : ""));
}
console.log(unfinished ? `\n${unfinished} run(s) did not finish in time` : "\nevery run finished");
process.exit(unfinished ? 1 : 0);
