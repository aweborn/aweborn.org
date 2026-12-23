// Files from a nearby phone (Phase 06 → Assets from a nearby device; Alex, 2026-12-23).
// Two browsers in one world, linked by the server's introduction as two phones on one Wi-Fi
// are. The first has a model; the second's internet delivers it at 300 bytes a second.
//   1. alone, nothing changes: the first loads its model from the network, nothing is traded
//   2. the second gets the model from the first over the link, checked, long before the
//      network could finish, and the network request is dropped
//   3. a copy that isn't the one the server names (an older web copy) is not given: the
//      network's copy is used
//   4. a model the server gives no hash for is never asked of a peer
//   5. the network drops a request outright: the model still comes from the first browser
// The rig has no genai-service, so the asset route and its ?digest=1 are played by a small
// server here (the real ones: server/genai-service/src/index.ts, web-digest.ts and their
// tests). The rig also runs no service worker, so the first browser's cache is filled by
// hand, as the service worker fills it on a phone that has loaded the model before.
import http from "node:http";
import { createHash } from "node:crypto";
import { launch, open, waitFor, sleep, savedPlayer, session, plantWorld, enterWorld, standAt, store, SYNC, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const sha = (b) => createHash("sha256").update(b).digest("hex");

/** A one-triangle model. `tint` changes its bytes, as rebuilding a web copy does. */
function glb(tint = 1) {
  const pos = Buffer.alloc(36);
  [[0, 0, 0], [1, 0, 0], [0, 1, 0]].forEach((p, i) => p.forEach((v, j) => pos.writeFloatLE(v, i * 12 + j * 4)));
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [tint, 0.5, 0.2, 1] } }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
  }));
  const jsonPad = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  // Padding the size of a real web copy's first megabyte, so the transfer is many chunks
  const bin = Buffer.concat([pos, Buffer.alloc(600_000, tint & 0xff)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jsonPad.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonPad.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, jsonPad, bh, bin]);
}

// Three models. A name is the hash of an original nobody downloads, so any 64 hex digits do.
const M1 = "1".repeat(64) + ".glb", M2 = "2".repeat(64) + ".glb", M3 = "3".repeat(64) + ".glb", M4 = "4".repeat(64) + ".glb";
const copy1 = glb(1);
const copy2now = glb(0.9), copy2old = glb(0.8); // the server rebuilt M2's web copy; the first browser still has the old one
const copy3 = glb(0.7), copy4 = glb(0.6);
const DIGEST = { [M1]: sha(copy1), [M2]: sha(copy2now), [M4]: sha(copy4) }; // none for M3
// What each browser's "internet" serves, and how
const NET = {
  a: { [M1]: [copy1, "fast"], [M2]: [copy2old, "fast"], [M3]: [copy3, "fast"], [M4]: [copy4, "fast"] },
  b: { [M1]: [copy1, "trickle"], [M2]: [copy2now, "late"], [M3]: [copy3, "late"], [M4]: [copy4, "dead"] },
};
const seen = { a: [], b: [] };
const dropped = [];

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const m = /^\/(a|b)\/assets\/([a-f0-9]{64}\.glb)$/.exec(u.pathname);
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!m) return void res.writeHead(404).end();
  const [, who, file] = m;
  if (u.searchParams.get("digest") === "1") {
    seen[who].push(`digest ${file[0]}`);
    if (!DIGEST[file]) return void res.writeHead(404).end();
    return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ sha256: DIGEST[file], bytes: 0 }));
  }
  const [bytes, how] = NET[who][file] ?? [];
  if (!bytes) return void res.writeHead(404).end();
  seen[who].push(`get ${file[0]}`);
  if (how === "dead") return void req.socket.destroy(); // the signal is gone: the request just fails
  res.writeHead(200, { "Content-Type": "model/gltf-binary", "Content-Length": bytes.length });
  if (how === "fast") return void res.end(bytes);
  if (how === "late") return void setTimeout(() => res.end(bytes), 2500);
  // A weak signal: the headers come at once, the file at 300 bytes a second (it would take over half an hour)
  let off = 0;
  const t = setInterval(() => { res.write(bytes.subarray(off, off + 300)); off += 300; if (off >= bytes.length) { clearInterval(t); res.end(); } }, 1000);
  res.on("close", () => { clearInterval(t); if (off < bytes.length) dropped.push(file[0]); });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const NETPORT = server.address().port;

/** Send this page's asset requests to the small server above, as browser `who`. */
async function routeAssets(page, who) {
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.origin === SYNC && /^\/assets\/[a-f0-9]{64}\.glb$/.test(u.pathname)) return req.continue({ url: `http://127.0.0.1:${NETPORT}/${who}${u.pathname}${u.search}` });
    req.continue();
  });
}
const stats = (page) => page.evaluate(async () => ({ ...(await import("/src/lib/peerAssets.ts")).peerFiles.stats }));
const prepared = (page, file) => page.evaluate(async (f) => !!(await import("/src/stores/modelShapes.ts")).useModelShapes.getState().models[f], file);
const peers = (page) => store(page, "lib/mesh", "useMeshStore", (s) => s.peers);
const place = (page, file, x) => page.evaluate(async (file, x) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  const me = (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId;
  return (await import("/src/stores/worldStore.ts")).placeModel(doc, file, "a rig triangle", { x, y: 0.5, z: 3 }, me);
}, file, x);
const cached = (page, file) => page.evaluate(async (url) => {
  const hit = await (await caches.open("aweborn-assets-v1")).match(url, { ignoreSearch: true });
  if (!hit) return null;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", await hit.arrayBuffer()));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}, `${SYNC}/assets/${file}`);
const fillCache = (page, file, bytes) => page.evaluate(async (url, b64) => {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  await (await caches.open("aweborn-assets-v1")).put(url, new Response(bin, { headers: { "Content-Type": "model/gltf-binary" } }));
}, `${SYNC}/assets/${file}?v=2`, bytes.toString("base64"));

const browser = await launch();
try {
  // ── 1. The first browser, alone ──
  const a = await open(browser, undefined, "phone");
  await waitFor(() => a.$(".touch-overlay"), 60000);
  await savedPlayer(a);
  await routeAssets(a, "a");
  const world = await plantWorld(a, "Nearby Files");
  await enterWorld(a, world);
  await a.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  await standAt(a, 0, 0.5, 0);
  for (const [f, bytes] of [[M1, copy1], [M2, copy2old], [M3, copy3], [M4, copy4]]) await fillCache(a, f, bytes);
  await place(a, M1, -2);
  const aLoaded = await waitFor(() => prepared(a, M1), 60000);
  check("alone: the first browser loads its model from the network", !!aLoaded, `(requests: ${seen.a.join(", ")})`);
  const a0 = await stats(a);
  check("alone: nothing is asked of anyone and no hash is fetched", a0.sent === 0 && a0.got === 0 && a0.refused === 0 && !seen.a.some((s) => s.startsWith("digest")), JSON.stringify(a0));

  // ── 2–4. A second browser joins on a weak signal ──
  const ctx = await browser.createBrowserContext();
  const b = await open(browser, undefined, "phone", ctx);
  await waitFor(() => b.$(".touch-overlay"), 60000);
  await session(b);
  await routeAssets(b, "b");
  const t0 = Date.now();
  await enterWorld(b, world, 0);
  await standAt(b, 0, 0.5, 0);
  const linked = await waitFor(async () => (await peers(a)) > 0 && (await peers(b)) > 0, 30000);
  check("the server introduces the two and they link directly", !!linked, `(${Date.now() - t0} ms after stepping in)`);

  const got1 = await waitFor(() => prepared(b, M1), 45000);
  const tPeer = Date.now() - t0;
  let sb = await stats(b), sa = await stats(a);
  check("the model arrives from the first browser while the network is still at its first kilobytes", !!got1 && sb.got === 1 && sb.gotBytes === copy1.length, `(${tPeer} ms; the network alone would need ${Math.round(copy1.length / 300 / 60)} minutes) ${JSON.stringify(sb)}`);
  check("the first browser gave exactly that file", sa.sent === 1 && sa.sentBytes === copy1.length, JSON.stringify(sa));
  check("the second browser asked the server what the file must hash to", seen.b.includes("digest 1"));
  check("its copy is kept, byte for byte the one the server names", (await cached(b, M1)) === DIGEST[M1]);
  const netDropped = await waitFor(() => dropped.includes("1"), 10000);
  check("the slow network request is dropped once the file is here", !!netDropped);

  // Two more models appear while the two are linked. The first browser loads each itself
  // before placing it, so what it answers depends on its copy and not on who was quicker.
  await a.evaluate(async (urls) => { for (const u of urls) await (await fetch(u)).arrayBuffer(); }, [M2, M3].map((f) => `${SYNC}/assets/${f}?v=2`));
  await place(a, M2, 0); await place(a, M3, 2);
  const got2 = await waitFor(() => prepared(b, M2), 45000);
  const got3 = await waitFor(() => prepared(b, M3), 45000);
  sb = await stats(b); sa = await stats(a);
  check("an older web copy is not given: the model comes from the network", !!got2 && seen.b.includes("digest 2") && sb.got === 1 && sa.sent === 1 && sa.refused === 1, `b ${JSON.stringify(sb)} a ${JSON.stringify(sa)}`);
  check("the network's copy of it is the one in use, and kept (no service worker here to keep it)", (await cached(b, M2)) === DIGEST[M2]);
  check("a model the server gives no hash for is never asked of a peer", !!got3 && seen.b.includes("digest 3") && sa.refused === 1 && sb.bad === 0 && sb.got === 1, `(the second browser's requests: ${seen.b.join(", ")})`);

  await a.evaluate(async (u) => (await fetch(u)).arrayBuffer(), `${SYNC}/assets/${M4}?v=2`);
  await place(a, M4, 4);
  const got4 = await waitFor(() => prepared(b, M4), 45000);
  sb = await stats(b); sa = await stats(a);
  check("the network drops the request outright: the model still comes from the first browser", !!got4 && seen.b.includes("get 4") && sb.got === 2 && sa.sent === 2 && (await cached(b, M4)) === DIGEST[M4], `b ${JSON.stringify(sb)}`);
  await b.screenshot({ path: `${RIG_DIR}/peer-files-b.png` });
  const errs = [...a.errors, ...b.errors].filter((e) => !/ERR_TUNNEL|ERR_ABORTED|ERR_FAILED|Failed to load resource/.test(e));
  check("no errors on either page", errs.length === 0, errs.slice(0, 3).join(" | "));
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
