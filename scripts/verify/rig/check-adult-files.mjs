// 18+ files end to end, the two real services together, no browser (Phase 07, 2026-12-23).
//   node --no-warnings --experimental-transform-types --import ./scripts/verify/rig/hooks.mjs scripts/verify/rig/check-adult-files.mjs
// Starts the real genai-service (fresh data folder, no keys, the stand-in 18+ maker on) and runs
// the sync-service's own code for making, rating, placing and serving against it in this process.
// No model key is needed: the two checks are stand-ins here (the all-ages check refuses anything
// with "nude" in it, the rater calls it adult, and one marked ask comes out over the hard line).
// What it proves: a "pretend 18+" picture and sound are made, kept only in the private home,
// refused in a world for everyone, served only through the gate, and gone when blocked.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as tcp } from "node:net";
import { mkdtempSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const freePort = () => new Promise((resolve) => { const s = tcp().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

// ── The real genai-service ───────────────────────────────────────────
const data = mkdtempSync(join(tmpdir(), "aw-adult-e2e-"));
const genaiPort = await freePort();
const GENAI = `http://127.0.0.1:${genaiPort}`;
const child = spawn(process.execPath, ["--no-warnings", "--import", "tsx", "src/index.ts"], {
  cwd: join(ROOT, "server/genai-service"),
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(genaiPort), HOST: "127.0.0.1", DATA_DIR: data, ADULT_FILE_PROVIDER: "stub", OPENROUTER_API_KEY: "", ELEVENLABS_API_KEY: "", MESHY_API_KEY: "", ASSETS_BUCKET: "" },
  stdio: "ignore",
});
const stop = () => child.kill("SIGKILL");
process.on("exit", stop);
for (let i = 0; i < 150 && !(await fetch(`${GENAI}/health`).catch(() => null))?.ok; i++) await sleep(100);

// ── The sync-service's own code, in this process ─────────────────────
process.env.GENAI_URL = GENAI;
process.env.DB_PATH = join(data, "sync.db");
const S = "../../../server/sync-service/src/";
const { initDb, getDb } = await import(`${S}persistence.ts`);
const { startCreation, creationStatus, handleAssets, handleAdultAssets } = await import(`${S}creations.ts`);
const { setClassifierForTests, setImageClassifierForTests } = await import(`${S}safety.ts`);
const { AdultGate, setAdultGate } = await import(`${S}adult-gate.ts`);
const { isAdultFile, AdultPasses } = await import(`${S}adult-files.ts`);
const { WorldAuthority } = await import(`${S}world-authority.ts`);
const Y = await import("../../../server/sync-service/node_modules/yjs/dist/yjs.mjs");
initDb();
const gate = new AdultGate(getDb(), () => true);
setAdultGate(gate);
const passes = new AdultPasses();
let hardLine = false; // the next finished picture "shows" something over the hard line
setClassifierForTests(async (_ref, texts, _rid, adult) => ({
  verdict: adult ? { allowed: true, rating: "adult" } : /nude/i.test(texts.join(" ")) ? { allowed: false, category: "sexual", suggestion: "" } : { allowed: true },
  costUsd: 0,
}));
setImageClassifierForTests(async (_ref, _url, _rid, adult) => ({
  verdict: adult && hardLine ? { allowed: false, category: "minor", suggestion: "" } : adult ? { allowed: true, rating: "adult" } : { allowed: true },
  costUsd: 0,
}));
const rechecked = [];
const rooms = {
  admission: { requestDraw: () => ({ ok: true, remainingToday: 100 }) },
  mana: { reserve: () => ({ ok: true }), settle: () => {}, release: () => {} },
  progress: { playerProgress: () => ({ chapter: 5, level: 1 }), creation: () => {} },
  recheckAdultWorld: (id) => { rechecked.push(id); return 0; },
};
const server = createServer((req, res) => {
  if (handleAdultAssets(req, res, (pass) => !!passes.accountOf(pass) && gate.allows("acct-ada", null))) return;
  if (handleAssets(req, res)) return;
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const SYNC = `http://127.0.0.1:${server.address().port}`;

const call = async (fn) => { let status = 0, out = {}; await fn((s, b) => { status = s; out = b; }); return { status, out }; };
async function make(prompt, kind, world) {
  const made = await call((j) => startCreation(rooms, "ada", { prompt, kind, seconds: 1 }, j, world ? { worldId: world } : null));
  if (made.status !== 200) return { made };
  for (let i = 0; i < 150; i++) {
    const s = await call((j) => creationStatus(rooms, "ada", made.out.jobId, j));
    if (s.out.status === "complete" || s.out.status === "failed") return { made, done: s.out };
    await sleep(100);
  }
  return { made, done: { status: "timeout" } };
}

try {
  // ── Making ──
  const refused = await make("a nude marble statue, painted", "image", null);
  check(refused.made.status === 422 && refused.made.out.error === "unsafe", "in a world for everyone the ask is refused, as it always was");

  const pic = await make("a nude marble statue, painted", "image", "w18");
  check(pic.made.status === 200 && pic.made.out.adult === true, "in an 18+ world, for a player the gate allows, it becomes an 18+ job");
  check(pic.done?.status === "complete" && pic.done.adult === true && /^[a-f0-9]{64}\.webp$/.test(pic.done.asset ?? ""), `the stand-in picture is made and handed out marked 18+ (${pic.done?.asset?.slice(0, 8)}…)`);
  const file = pic.done.asset;
  check(isAdultFile(file), "it is on the sync service's list of 18+ files");
  check(gate.worldHolds("w18") && rechecked.join() === "w18", "its world now holds adult content, and everyone in it was asked about again");

  // ── Where it lives ──
  check(existsSync(join(data, "assets", "adult", file)) && !existsSync(join(data, "assets", file)), "on disk it is only in the private home");
  check(!readdirSync(join(data, "assets")).some((f) => f.endsWith(".webp")), "no picture sits beside the public files");
  check((await fetch(`${GENAI}/assets/${file}`, { redirect: "manual" })).status === 404, "genai has no public address for it");
  check((await fetch(`${SYNC}/assets/${file}`, { redirect: "manual" })).status === 404, "nor has the sync service");

  // ── The gate ──
  check((await fetch(`${SYNC}/assets/adult/${file}`)).status === 403, "without a pass: refused");
  check((await fetch(`${SYNC}/assets/adult/${file}?p=${"z".repeat(32)}`)).status === 403, "with a made-up pass: refused");
  gate.setPassed("acct-ada", true);
  const { pass } = passes.issue("acct-ada");
  const got = await fetch(`${SYNC}/assets/adult/${file}?p=${pass}`);
  const bytes = new Uint8Array(await got.arrayBuffer());
  check(got.status === 200 && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP" && bytes.length > 500, `with a pass: the picture itself (${bytes.length} bytes of WebP)`);
  check(got.headers.get("cache-control") === "private, no-store", "marked private, no-store");
  passes.revoke("acct-ada");
  check((await fetch(`${SYNC}/assets/adult/${file}?p=${pass}`)).status === 403, "the pass taken back (the switch went off): refused again");

  // ── Placing ──
  const place = (holds, asset) => {
    const doc = new Y.Doc();
    doc.getMap("meta").set("creator", "owner");
    const authority = new WorldAuthority(doc, () => holds);
    const client = new Y.Doc();
    Y.applyUpdate(client, Y.encodeStateAsUpdate(doc));
    const updates = [];
    client.on("update", (u) => updates.push(u));
    client.transact(() => {
      const m = new Y.Map();
      for (const [k, v] of Object.entries({ id: "o1", type: "picture", x: 0, y: 1, z: 0, rotX: 0, rotY: 0, rotZ: 0, scaleX: 1, scaleY: 1, scaleZ: 1, material: "default", placedBy: "ada", placedAt: 1, asset, prompt: "x" })) m.set(k, v);
      client.getMap("objects").set("o1", m);
    });
    for (const u of updates) authority.apply(u, "client", { id: "ada", owner: false });
    return doc.getMap("objects").get("o1")?.toJSON();
  };
  check(place(false, file) === undefined, "placed in a world for everyone (or an 18+ world with nothing adult in it): reverted before it is kept");
  const kept = place(true, file);
  check(kept?.asset === file && kept.adult === true, "placed in an 18+ world that holds adult content: kept, with the server's mark");

  // ── A sound goes the same way ──
  const snd = await make("waves on a nude beach at night", "sound", "w18");
  const wav = snd.done?.asset ?? "";
  check(snd.done?.status === "complete" && snd.done.adult === true && wav.endsWith(".wav"), "an 18+ sound is made the same way");
  check((await fetch(`${SYNC}/assets/${wav}`)).status === 404 && (await fetch(`${SYNC}/assets/${wav}?digest=1`)).status === 404, "no public address and no hash for phones to pass it by");
  const p2 = passes.issue("acct-ada").pass;
  const heard = await fetch(`${SYNC}/assets/adult/${wav}?p=${p2}`);
  check(heard.status === 200 && heard.headers.get("content-type") === "audio/wav", "through the gate: the sound");
  await heard.arrayBuffer();

  // ── An ordinary making in the same world is untouched ──
  const plain = await make("a marble fountain", "image", "w18");
  check(plain.done?.status === "complete" && plain.done.adult === undefined && !isAdultFile(plain.done.asset), "an ask fit for everyone, made in the 18+ world, is an ordinary file");
  check((await fetch(`${SYNC}/assets/${plain.done.asset}`)).status === 200, "with its public address as before");
  check((await fetch(`${SYNC}/assets/adult/${plain.done.asset}?p=${p2}`)).status === 404, "and nothing at the gated one");

  // ── Over the hard line ──
  hardLine = true;
  const bad = await make("a nude scene the check will refuse", "image", "w21");
  check(bad.done?.status === "failed" && bad.done.asset === undefined, "a finished picture over the hard line is never handed out");
  check(!gate.worldHolds("w21"), "and doesn't mark its world");
  const made = readdirSync(join(data, "assets", "adult")).filter((f) => f.endsWith(".webp") && f !== file);
  check(made.length === 1 && !isAdultFile(made[0]), "it is on no list");
  check((await fetch(`${GENAI}/assets/adult/${made[0]}`)).status === 410, "and genai will not serve it again, even from the private home");
} finally {
  server.close();
  stop();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
