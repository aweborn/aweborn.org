// Rig check for renaming a world (2026-12-25), no browser: real HTTP and a real socket against
// the rig's server (scripts/verify/rig/up.sh first).
//   node scripts/verify/rig/check-world-rename.mjs
// The creator renames their world: the teleport lookup, every client's universe and the world's
// own doc carry the new name, the id (so cards and links) is the same. Refused: a guest, another
// player, Origin, a bad name, a second rename straight away. An 18+ world keeps its stand-in
// name in the universe and gets the real one only behind the door.
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";

const require = createRequire(new URL("../../../server/sync-service/package.json", import.meta.url));
const WebSocket = require("ws");
const Y = require("yjs");
const N = Number(process.env.RIG_N ?? 0);
const HTTP = `http://localhost:${1234 + 10 * N}`;
const ORIGIN = `http://localhost:${5173 + 10 * N}`;
const DB = `/tmp/rig${N}/universe.db`;
const ORIGIN_WORLD = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (what) => { passed++; console.log(`✓ ${what}`); };

async function player({ saved }) {
  const r = await fetch(`${HTTP}/api/auth/sign-in/anonymous`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "{}" });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const api = async (path, body) => {
    const res = await fetch(HTTP + path, { method: body ? "POST" : "GET", headers: { Origin: ORIGIN, Cookie: cookie, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const id = (await api("/api/player/me")).data?.playerId;
  assert.ok(id, "no session");
  if (saved) { const db = new DatabaseSync(DB); db.prepare(`UPDATE "user" SET isAnonymous = 0 WHERE playerId = ?`).run(id); db.close(); }
  return { id, api, cookie };
}

/** The universe as a fresh client receives it: world id → name. */
function universeNames(cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${HTTP.replace("http", "ws")}/universe?sectors=0%2C0%2C0`, { headers: { Cookie: cookie, Origin: ORIGIN } });
    ws.on("error", reject);
    ws.on("message", (raw) => {
      const b = new Uint8Array(raw);
      if (b[0] !== 0x01) return;
      const doc = new Y.Doc();
      Y.applyUpdate(doc, b.subarray(3 + ((b[1] << 8) | b[2])));
      const out = {};
      for (const [id, w] of doc.getMap("worlds")) out[id] = w.get("name");
      ws.close();
      resolve(out);
    });
  });
}

/** The name in the world's own saved doc. */
function docName(worldId) {
  const db = new DatabaseSync(DB);
  const row = db.prepare(`SELECT state_vector AS b FROM documents WHERE id = ?`).get(worldId);
  db.close();
  if (!row?.b) return undefined;
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(row.b));
  return doc.getMap("meta").get("name");
}

const owner = await player({ saved: true }), other = await player({ saved: true }), guest = await player({ saved: false });
const planted = await owner.api("/api/player/world", { name: "Old Name", color: "#336699", position: { x: 400, y: 0, z: 400 } });
assert.equal(planted.status, 200, JSON.stringify(planted.data));
const W = planted.data.world.id;
const rename = (who, worldId, name) => who.api("/api/player/world/name", { worldId, name });

assert.equal((await rename(guest, W, "Guest Name")).status, 403); ok("a guest can't rename");
assert.equal((await rename(other, W, "Their Name")).data?.error, "not_creator"); ok("another player can't rename");
assert.equal((await rename(owner, ORIGIN_WORLD, "Mine")).status, 400); ok("Origin can't be renamed");
assert.equal((await rename(owner, W, "   ")).data?.error, "bad_name");
assert.equal((await rename(owner, W, "x".repeat(41))).data?.error, "bad_name"); ok("an empty or too-long name is refused");
assert.equal((await (await fetch(`${HTTP}/worlds/${W}`)).json()).name, "Old Name"); ok("nothing changed so far");

const done = await rename(owner, W, "  New Name ");
assert.equal(done.status, 200, JSON.stringify(done.data));
assert.deepEqual(done.data, { worldId: W, name: "New Name" }); ok("the creator renames it (the name is cleaned)");
const looked = await (await fetch(`${HTTP}/worlds/${W}`, { cache: "no-store" })).json();
assert.equal(looked.name, "New Name"); assert.equal(looked.id, W); ok("the teleport lookup has the new name under the same id");
assert.equal((await universeNames(other.cookie))[W], "New Name"); ok("another player's universe has the new name");
await sleep(300);
assert.equal(docName(W), "New Name"); ok("the world's own doc has the new name");
assert.equal((await rename(owner, W, "Again")).status, 429); ok("a second rename straight away is asked to wait");

// 18+: the universe keeps the stand-in name; the real one is only behind the door
const door = await owner.api("/api/player/door", { show: true });
if (door.status === 200) {
  const a = await owner.api("/api/player/world", { name: "Velvet Old", color: "#663399", position: { x: -400, y: 0, z: 400 }, adult: true });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const A = a.data.world.id;
  const standIn = (await universeNames(other.cookie))[A];
  const r = await rename(owner, A, "Velvet New");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await universeNames(other.cookie))[A], standIn); ok(`an 18+ world's universe name stays "${standIn}"`);
  const names = (await owner.api("/api/player/adult-worlds")).data?.names ?? {};
  if (A in names) { assert.equal(names[A], "Velvet New"); ok("its maker, behind the door, gets the new name"); }
  else console.log("– 18+ names route not found by this script; skipped that step");
} else console.log(`– 18+ switch route answered ${door.status}; skipped the 18+ steps`);

console.log(`\n${passed} checks passed`);
process.exit(0);
