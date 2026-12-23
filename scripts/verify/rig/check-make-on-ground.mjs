// Make ▸ Object puts the finished model on the ground in front of its maker (2026-12-23,
// pull request #3). Before, it went to a fixed height of 0.5: where the ground was higher
// a 1 m model sat inside the ground and was never seen (found 2026-12-22 while live-testing
// the Meshy v2 move, when the animated robot could not be seen).
// The maker's two routes are faked (no gen AI in the sandbox), so a making finishes at once.
// The player, the world, its terrain, the Make sheet and the placing are real.
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, enterWorld, standAt, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const cors = (req) => ({ "Access-Control-Allow-Origin": req.headers().origin ?? "*", "Access-Control-Allow-Credentials": "true" });
const json = (req, body) => req.respond({ status: 200, contentType: "application/json", headers: cors(req), body: JSON.stringify(body) });
const r2 = (n) => Math.round(n * 100) / 100;

// A plateau in the middle of a small world: the ground there is well above 0.5
const TERRAIN = { kind: "voxel", size: [64, 32, 64], seed: 1, blocks: [{ id: "stone", name: "Stone", color: "#777777" }], features: [{ type: "plateau", at: [32, 0, 32], radius: 20, height: 4, block: "stone" }] };

/** Height of the ground under a point of the world (null: the world has no terrain). */
const groundAt = (page, x, z) => page.evaluate(async (x, z) => {
  const t = (await import("/src/stores/worldStore.ts")).useWorldStore.getState().voxelTerrain;
  if (!t) return null;
  const { placeOnTerrain } = await import("/src/stores/worldVoxels.ts");
  return placeOnTerrain(t, [x + t.size[0] / 2, 0, z + t.size[2] / 2]).y;
}, x, z);
const me = (page) => page.evaluate(async () => {
  const s = (await import("/src/systems/InteriorController.ts")).interiorController.state;
  return { x: s.x, y: s.y, z: s.z, fx: s.fx, fz: s.fz };
});
const models = (page) => page.evaluate(async () =>
  [...(await import("/src/stores/worldStore.ts")).useWorldStore.getState().liveObjects.values()].filter((o) => o.type === "model").map((o) => ({ id: o.id, x: o.x, y: o.y, z: o.z, prompt: o.prompt })));

/** Make ▸ Object by tapping: open the sheet, say what to make, send it; returns the placed model (or null). */
async function make(page, prompt) {
  const before = (await models(page)).length;
  await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().setSheet("create", true));
  if (!(await waitFor(() => page.$("#create-prompt"), 15000))) return null;
  await page.click("#create-prompt");
  await page.type("#create-prompt", prompt);
  await page.evaluate(() => document.querySelector("#create-submit").click());
  const placed = await waitFor(async () => { const all = await models(page); return all.length > before ? all.find((o) => o.prompt === prompt) ?? all.at(-1) : null; }, 20000);
  return placed;
}

const size = process.env.VP ?? "phone";
const browser = await launch();
const page = await open(browser, undefined, size);
await waitFor(() => page.$(size === "desktop" ? ".canvas-container canvas" : ".touch-overlay"), 60000);
await savedPlayer(page);
const posts = [];
await page.setRequestInterception(true);
page.on("request", (req) => {
  const u = new URL(req.url());
  if (!u.pathname.startsWith("/api/player/create")) return req.continue();
  if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: { ...cors(req), "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET,POST" } });
  if (u.pathname === "/api/player/create") { posts.push(JSON.parse(req.postData() ?? "{}")); return json(req, { jobId: `job-rig-${posts.length}` }); }
  return json(req, { status: "complete", kind: "model", progress: 100, asset: `rig/no-such-model-${posts.length}.glb` });
});

// ── 1. A world with ground above 0.5 ──
const high = await plantWorld(page, "High Ground");
await enterWorld(page, high);
await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
await page.evaluate(async (terrain) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  (await import("/src/stores/worldStore.ts")).setVoxelTerrain(doc, terrain, null);
}, TERRAIN);
const hasTerrain = await waitFor(() => groundAt(page, 0, 0).then((g) => g !== null), 20000);
check("the world has its terrain", !!hasTerrain);
const g0 = await groundAt(page, 0, 0);
await standAt(page, 0, g0, 0);
await sleep(1500);
let p = await me(page);
const ahead = { x: p.x + p.fx * 2.5, z: p.z + p.fz * 2.5 };
const gAhead = await groundAt(page, ahead.x, ahead.z);
check("the ground in front of the maker is higher than the old fixed height", gAhead >= 1, `(ground ${r2(gAhead)} m; the old placing put a model's middle at 0.5 m)`);

const robot = await make(page, "a clay robot");
check("Make ▸ Object placed a model", !!robot, robot ? `(at ${r2(robot.x)}, ${r2(robot.y)}, ${r2(robot.z)}; asked: ${JSON.stringify(posts[0])})` : "(nothing placed)");
if (robot) {
  const g = await groundAt(page, robot.x, robot.z);
  check("it stands on the ground: its middle is half a metre above it", Math.abs(robot.y - (g + 0.5)) < 0.02, `(ground ${r2(g)} m, the model's middle ${r2(robot.y)} m, so its base is at ${r2(robot.y - 0.5)} m)`);
  check("none of it is under the ground", robot.y - 0.5 >= g - 0.02, `(base ${r2(robot.y - 0.5)} m, ground ${r2(g)} m)`);
  p = await me(page);
  const d = Math.hypot(robot.x - p.x, robot.z - p.z);
  check("it is in front of the maker, about 2.5 m away", Math.abs(d - 2.5) < 0.6 && (robot.x - p.x) * p.fx + (robot.z - p.z) * p.fz > 1.5, `(${r2(d)} m away)`);
}
await sleep(1200);
await page.screenshot({ path: `${RIG_DIR}/make-on-ground-${size}.png` });

// A creature that comes alive takes the same road
await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().setSheet("create", true));
await waitFor(() => page.$("#make-alive"), 10000);
await page.evaluate(() => { const a = document.querySelector("#make-alive"); if (a && !a.checked) a.click(); });
const creature = await make(page, "a creature that comes alive");
check("a creature made to come alive is placed too", !!creature && posts.at(-1)?.alive === true, creature ? `(asked: ${JSON.stringify(posts.at(-1))})` : "(nothing placed)");
if (creature) {
  const g = await groundAt(page, creature.x, creature.z);
  check("the creature stands on the ground", Math.abs(creature.y - (g + 0.5)) < 0.02, `(ground ${r2(g)} m, its middle ${r2(creature.y)} m)`);
}
await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().close());

// ── 2. A world with no terrain: nothing changes there ──
const flat = await plantWorld(page, "Flat Ground", { x: 600, y: 0, z: 300 });
await enterWorld(page, flat);
const flatGround = await groundAt(page, 0, 0);
if (flatGround === null) {
  await standAt(page, 0, 0, 0);
  await sleep(800);
  p = await me(page);
  const box = await make(page, "a wooden box");
  check("in a world with no terrain a model is placed too", !!box);
  if (box) check("there its middle is half a metre above where the maker stands: 0.5 m on the flat ground, as before", Math.abs(p.y) < 0.02 && Math.abs(box.y - 0.5) < 0.02, `(the maker stands at ${r2(p.y)} m, the model's middle is at ${r2(box.y)} m)`);
} else {
  console.log(`note  a newly planted world already has terrain here (ground ${r2(flatGround)} m at its middle); the no-terrain case was not run`);
}

const errs = page.errors.filter((e) => !/Failed to load resource|no-such-model|404/.test(e));
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
