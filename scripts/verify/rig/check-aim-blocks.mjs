// A block goes on what the player looks at (playtest 2027-01-01, item 4; shared/aim-block.ts).
// Against the real server and app, on flat shaped ground, as a saved player with a block in hand:
//  - looking level across flat ground, the old rule holds (the cell 2 m ahead, on the ground);
//  - looking down, the block goes on the ground where the look lands, nearer than 2 m;
//  - looking at the side of a block three off the ground, the new block goes against that side,
//    three off the ground, with nothing under it; looking at that one, the next goes out further
//    (a bridge); looking at a block's top, the new block goes on top;
//  - the see-through preview is where the block then goes, every time;
//  - looking straight down at one's own feet, or at something out of reach, the old rule holds;
//  - with the Snap switch off nothing changed: the block stays 2 m ahead at the height of the feet.
// Every block reaches the server (another page in the world sees it where it was put).
//   scripts/verify/rig/up.sh && node scripts/verify/rig/check-aim-blocks.mjs      (VP=phone|small|landscape|desktop)
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, enterWorld, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const r2 = (n) => Math.round(n * 100) / 100;
const at = (o) => (o ? `(${r2(o.x)}, ${r2(o.y)}, ${r2(o.z)})` : "(nothing)");
const same = (a, b) => !!a && !!b && Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) < 0.001 && Math.abs(a.z - b.z) < 0.001;
const TERRAIN = { kind: "voxel", size: [64, 32, 64], seed: 1, blocks: [{ id: "stone", name: "Stone", color: "#777777" }], features: [{ type: "plateau", at: [32, 0, 32], radius: 24, height: 4, block: "stone" }] };
const STONE = { id: "stone", name: "Stone", color: "#8a8f98" };

const groundAt = (page, x, z) => page.evaluate(async (x, z) => {
  const t = (await import("/src/stores/worldStore.ts")).useWorldStore.getState().voxelTerrain;
  if (!t) return null;
  const { placeOnTerrain } = await import("/src/stores/worldVoxels.ts");
  return placeOnTerrain(t, [x + t.size[0] / 2, 0, z + t.size[2] / 2]).y;
}, x, z);
const objects = (page) => page.evaluate(async () =>
  [...(await import("/src/stores/worldStore.ts")).useWorldStore.getState().objects.values()].filter((o) => o.type === "block").map((o) => ({ id: o.id, x: o.x, y: o.y, z: o.z })));
const fire = (page, name) => page.evaluate((name) => { window.dispatchEvent(new CustomEvent(name)); }, name);
const equip = (page, item) => page.evaluate(async (item) => (await import("/src/stores/heldItemStore.ts")).useHeldItemStore.getState().equip(item), item);
const preview = (page) => page.evaluate(async () => {
  const m = await import("/src/stores/heldItemStore.ts");
  const item = m.useHeldItemStore.getState().item;
  return item ? m.computePlacementTarget(item) : null;
});
/** Stand somewhere, face a way and look up (+) or down (−); then wait until the camera has come round. */
async function look(page, x, y, z, fx, fz, pitch) {
  await page.evaluate(async (x, y, z, fx, fz, pitch) => {
    const { interiorController: c } = await import("/src/systems/InteriorController.ts");
    const l = Math.hypot(fx, fz);
    c.state = { ...c.state, x, y, z, vx: 0, vy: 0, vz: 0, fx: fx / l, fz: fz / l, pitch };
    c.prev = c.state;
    c.camSnap = true;
  }, x, y, z, fx, fz, pitch);
  const aim = () => page.evaluate(async () => { const a = (await import("/src/stores/heldItemStore.ts")).viewAim; const l = Math.hypot(a.dx, a.dy, a.dz) || 1; return { on: a.on, ex: a.ex, ez: a.ez, dx: a.dx / l, dy: a.dy / l, dz: a.dz / l }; });
  let last = null;
  return waitFor(async () => {
    const a = await aim();
    const still = last && a.on && Math.abs(a.ex - x) < 0.01 && Math.abs(a.ez - z) < 0.01 && Math.hypot(a.dx - last.dx, a.dy - last.dy, a.dz - last.dz) < 0.002;
    last = a;
    return still ? a : null;
  }, 20000, 400);
}
/** Place what is in the hand; returns where the preview was and the new block. */
async function place(page) {
  const before = new Set((await objects(page)).map((o) => o.id));
  const ghost = await preview(page);
  await fire(page, "aweborn:place-held");
  const made = await waitFor(async () => (await objects(page)).find((o) => !before.has(o.id)) ?? null, 15000);
  return { ghost, made };
}
/** Put a block somewhere without looking (to set the scene). */
const setBlock = (page, x, y, z) => page.evaluate(async (block, x, y, z) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  const me = (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId;
  return (await import("/src/stores/worldStore.ts")).placeBlock(doc, block, { x, y, z }, me);
}, STONE, x, y, z);

const size = process.env.VP ?? "phone";
const browser = await launch();
try {
  const ctx = await browser.createBrowserContext();
  const page = await open(browser, undefined, size, ctx);
  await waitFor(() => page.$(size === "desktop" ? ".canvas-container canvas" : ".touch-overlay"), 60000);
  await savedPlayer(page);
  const world = await plantWorld(page, "Look Ground");
  await enterWorld(page, world);
  await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  await page.evaluate(async (terrain) => {
    const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
    (await import("/src/stores/worldStore.ts")).setVoxelTerrain(doc, terrain, null);
  }, TERRAIN);
  check("the world has its ground", !!(await waitFor(() => groundAt(page, 0, 0).then((g) => g !== null), 20000)));
  const g = await groundAt(page, 0, 0);
  check("Snap is on to begin with", await page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useSnapStore.getState().snap));
  await equip(page, { kind: "block", block: STONE });

  // ── Looking level across flat ground: the old rule ──
  check("the camera comes round to where the player looks", !!(await look(page, 0.5, g, 0.5, 1, 0, 0)));
  let p = await place(page);
  check("looking level over flat ground: the block is in the cell 2 m ahead, on the ground (the old rule)", same(p.made, { x: 2.5, y: g + 0.5, z: 0.5 }), at(p.made));
  check("  and the preview was there", same(p.ghost, p.made), at(p.ghost));

  // ── Looking down: on the ground where the look lands ──
  await look(page, 0.5, g, 10.5, 1, 0, -0.8);
  p = await place(page);
  check("looking down: the block is on the ground where the look lands, nearer than 2 m", !!p.made && Math.abs(p.made.y - (g + 0.5)) < 0.001 && p.made.z === 10.5 && p.made.x === 1.5, at(p.made));
  check("  and the preview was there", same(p.ghost, p.made), at(p.ghost));

  // ── A column three high; looking at the side of the third block ──
  for (const h of [0.5, 1.5, 2.5]) await setBlock(page, 3.5, g + h, 20.5);
  await waitFor(async () => (await objects(page)).filter((o) => o.x === 3.5 && o.z === 20.5).length === 3, 10000);
  await look(page, 0.5, g, 20.5, 1, 0, 0.6);
  p = await place(page);
  check("looking at the side of the block three off the ground: the new block is against that side, three off the ground", same(p.made, { x: 2.5, y: g + 2.5, z: 20.5 }), at(p.made));
  check("  not on the ground, and nothing is under it", !!p.made && !(await objects(page)).some((o) => o.x === 2.5 && o.z === 20.5 && o.y < g + 2));
  check("  and the preview was there", same(p.ghost, p.made), at(p.ghost));
  await sleep(800);
  await page.screenshot({ path: `${RIG_DIR}/aim-blocks-${size}-1-side.png` });
  p = await place(page);
  check("looking at that block: the next goes out from it, a bridge with nothing under it", same(p.made, { x: 1.5, y: g + 2.5, z: 20.5 }), at(p.made));
  check("  and the preview was there", same(p.ghost, p.made), at(p.ghost));
  await sleep(800);
  await page.screenshot({ path: `${RIG_DIR}/aim-blocks-${size}-2-bridge.png` });

  // ── Looking at the top of a block ──
  await setBlock(page, 2.5, g + 0.5, -15.5);
  await waitFor(async () => (await objects(page)).some((o) => o.x === 2.5 && o.z === -15.5), 10000);
  await look(page, 0.5, g, -15.5, 1, 0, 0);
  p = await place(page);
  check("looking at the top of a block: the new block is on top of it", same(p.made, { x: 2.5, y: g + 1.5, z: -15.5 }), at(p.made));
  check("  and the preview was there", same(p.ghost, p.made), at(p.ghost));

  // ── The old rule when there is nothing to look at ──
  await look(page, -9.5, g, 0.5, 1, 0, -1.3);
  p = await place(page);
  check("looking straight down at one's own feet: not on oneself, the cell 2 m ahead", same(p.made, { x: -7.5, y: g + 0.5, z: 0.5 }), at(p.made));
  await setBlock(page, -3.5, g + 1.5, -9.5);
  await waitFor(async () => (await objects(page)).some((o) => o.x === -3.5 && o.z === -9.5), 10000);
  await look(page, -9.5, g, -9.5, 1, 0, 0.25);
  p = await place(page);
  check("looking at a block 5.5 m off: out of reach, the cell 2 m ahead", same(p.made, { x: -7.5, y: g + 0.5, z: -9.5 }), at(p.made));

  // ── Snap off: as before ──
  await page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useSnapStore.getState().toggle());
  await look(page, 0.5, g, 20.5, 1, 0, 0.6);
  p = await place(page);
  check("Snap off, looking at the same wall: the block stays 2 m ahead at the height of the feet, as before", same(p.made, { x: 2.5, y: g + 0.5, z: 20.5 }), at(p.made));
  await page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useSnapStore.getState().toggle());

  // ── The server kept them where they were put ──
  const mine = await objects(page);
  const ctx2 = await browser.createBrowserContext();
  const other = await open(browser, undefined, "phone", ctx2);
  await savedPlayer(other);
  await enterWorld(other, world);
  const seen = await waitFor(async () => { const o = await objects(other); return o.length === mine.length ? o : null; }, 20000);
  check(`another player in the world sees all ${mine.length} blocks where they were put`, !!seen && mine.every((m) => seen.some((o) => o.id === m.id && same(o, m))));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
