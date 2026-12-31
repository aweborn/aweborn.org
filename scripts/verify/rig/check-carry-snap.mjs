// A block picked up and set down again rests on the grid, as it did when first placed
// (Alex, 2026-12-31: moved blocks were left between cells, at any angle).
// Against the real server and app: a saved player places two blocks from the hand, grabs
// one, carries it to a spot between cells facing a slant, turns it, and sets it down; then
// sets it down on the other block. A shape set down the same way stays where it was let go.
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, enterWorld, standAt, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const r2 = (n) => Math.round(n * 100) / 100;
const TERRAIN = { kind: "voxel", size: [64, 32, 64], seed: 1, blocks: [{ id: "stone", name: "Stone", color: "#777777" }], features: [{ type: "plateau", at: [32, 0, 32], radius: 20, height: 4, block: "stone" }] };

const groundAt = (page, x, z) => page.evaluate(async (x, z) => {
  const t = (await import("/src/stores/worldStore.ts")).useWorldStore.getState().voxelTerrain;
  if (!t) return null;
  const { placeOnTerrain } = await import("/src/stores/worldVoxels.ts");
  return placeOnTerrain(t, [x + t.size[0] / 2, 0, z + t.size[2] / 2]).y;
}, x, z);
const face = (page, x, y, z, fx, fz) => page.evaluate(async (x, y, z, fx, fz) => {
  const { interiorController: c } = await import("/src/systems/InteriorController.ts");
  const l = Math.hypot(fx, fz);
  c.state = { ...c.state, x, y, z, vx: 0, vy: 0, vz: 0, fx: fx / l, fz: fz / l };
  c.prev = c.state;
}, x, y, z, fx, fz);
const objects = (page) => page.evaluate(async () =>
  [...(await import("/src/stores/worldStore.ts")).useWorldStore.getState().objects.values()].map((o) => ({ id: o.id, type: o.type, x: o.x, y: o.y, z: o.z, rotY: o.rotY ?? 0, carry: !!o.carry })));
const one = async (page, id) => (await objects(page)).find((o) => o.id === id);
const equip = (page, item) => page.evaluate(async (item) => (await import("/src/stores/heldItemStore.ts")).useHeldItemStore.getState().equip(item), item);
const fire = (page, name, detail) => page.evaluate((name, detail) => { window.dispatchEvent(new CustomEvent(name, { detail })); }, name, detail);
const carrying = (page) => page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useHeldItemStore.getState().carryingId);
const inHands = (page) => page.evaluate(async () => ({ ...(await import("/src/stores/livePosition.ts")).localCarry }));
const onCell = (v) => Math.abs((((v - 0.5) % 1) + 1) % 1) < 0.001 || Math.abs((((v - 0.5) % 1) + 1) % 1 - 1) < 0.001;

/** Place what is in the hand; returns the new object. */
async function place(page) {
  const before = new Set((await objects(page)).map((o) => o.id));
  await fire(page, "aweborn:place-held");
  return waitFor(async () => (await objects(page)).find((o) => !before.has(o.id)) ?? null, 15000);
}
/** Grab what is in front (GRAB), and wait until it is in the hands. */
async function grab(page, id) {
  await fire(page, "aweborn:carry-toggle");
  return waitFor(async () => (await carrying(page)) === id, 10000);
}
/** Set down (GRAB again), and wait until nobody carries it. */
async function setDown(page, id) {
  await fire(page, "aweborn:carry-toggle");
  await waitFor(async () => (await carrying(page)) === null, 10000);
  return waitFor(async () => { const o = await one(page, id); return o && !o.carry ? o : null; }, 10000);
}

const size = process.env.VP ?? "phone";
const browser = await launch();
const page = await open(browser, undefined, size);
await waitFor(() => page.$(size === "desktop" ? ".canvas-container canvas" : ".touch-overlay"), 60000);
await savedPlayer(page);
const world = await plantWorld(page, "Grid Ground");
await enterWorld(page, world);
await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
await page.evaluate(async (terrain) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  (await import("/src/stores/worldStore.ts")).setVoxelTerrain(doc, terrain, null);
}, TERRAIN);
check("the world has its terrain", !!(await waitFor(() => groundAt(page, 0, 0).then((g) => g !== null), 20000)));
const g = await groundAt(page, 0, 0);

// ── Two blocks from the hand, as always: on the grid ──
await equip(page, { kind: "block", block: { id: "stone", name: "Stone", color: "#8a8f98" } });
await face(page, 0.5, g, 0.5, 1, 0);
await sleep(600);
const a = await place(page);
check("a block placed from the hand is on the grid", !!a && onCell(a.x) && onCell(a.z) && Math.abs(a.y - (g + 0.5)) < 0.001, a ? `(${r2(a.x)}, ${r2(a.y)}, ${r2(a.z)}; ground ${r2(g)})` : "(nothing placed)");
await face(page, 0.5, g, 6.5, 1, 0);
await sleep(600);
const b = await place(page);
check("a second one, six cells away", !!b && onCell(b.x) && onCell(b.z), b ? `(${r2(b.x)}, ${r2(b.y)}, ${r2(b.z)})` : "(nothing placed)");
await page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useHeldItemStore.getState().clear());

// ── Grab the first, carry it somewhere between cells, facing a slant, and turn it ──
await face(page, 0.5, g, 0.5, 1, 0);
await sleep(600);
check("GRAB picks the block up", !!(await grab(page, a.id)));
await face(page, -4.27, g, -3.61, 0.8, 0.6);
await sleep(1200);
const h = await inHands(page);
check("in the hands it is shown in a cell, not between cells", h.id === a.id && onCell(h.x) && onCell(h.z) && onCell(h.y), `(${r2(h.x)}, ${r2(h.y)}, ${r2(h.z)})`);
await fire(page, "aweborn:held-adjust", "rotRight");
await sleep(400);
await page.screenshot({ path: `${RIG_DIR}/carry-snap-${size}-held.png` });
const down = await setDown(page, a.id);
check("set down, it is in a cell", !!down && onCell(down.x) && onCell(down.z), down ? `(${r2(down.x)}, ${r2(down.y)}, ${r2(down.z)})` : "");
const gd = down ? await groundAt(page, down.x, down.z) : null;
check("and sits on the ground there", !!down && Math.abs(down.y - (gd + 0.5)) < 0.001, `(ground ${r2(gd)}, its middle ${r2(down?.y)})`);
check("and faces a side to the grid (it was turned an eighth of a half turn)", !!down && Math.abs(down.rotY % (Math.PI / 2)) < 0.001, `(turn ${r2(down?.rotY)})`);
check("it moved away from where it was", !!down && Math.hypot(down.x - a.x, down.z - a.z) > 2);
await sleep(800);
await page.screenshot({ path: `${RIG_DIR}/carry-snap-${size}-down.png` });

// ── Set it down where the other block is: it goes on top ──
await face(page, down.x - 1.7, g, down.z, 1, 0);
await sleep(600);
check("GRAB picks it up again", !!(await grab(page, a.id)));
await face(page, b.x - 1.62, g, b.z + 0.13, 1, 0);
await sleep(1200);
const top = await setDown(page, a.id);
check("set down on the other block, it rests on top of it, in the same column", !!top && Math.abs(top.x - b.x) < 0.001 && Math.abs(top.z - b.z) < 0.001 && Math.abs(top.y - (b.y + 1)) < 0.001, top ? `(${r2(top.x)}, ${r2(top.y)}, ${r2(top.z)}; the other at ${r2(b.x)}, ${r2(b.y)}, ${r2(b.z)})` : "");
await sleep(800);
await page.screenshot({ path: `${RIG_DIR}/carry-snap-${size}-stacked.png` });

// ── A shape is not a block: it stays where it is let go ──
await equip(page, { kind: "shape", shape: { id: "sphere", name: "Sphere" }, color: "#ff8800", size: 1, rotY: 0 });
await face(page, -10.3, g, 8.2, 0.6, 0.8);
await sleep(600);
const s = await place(page);
await page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useHeldItemStore.getState().clear());
check("a shape is placed", !!s && s.type !== "block", s ? `(${s.type} at ${r2(s.x)}, ${r2(s.z)})` : "(nothing placed)");
if (s) {
  check("GRAB picks the shape up", !!(await grab(page, s.id)));
  await face(page, -12.37, g, 3.21, 0.6, 0.8);
  await sleep(1200);
  const sd = await setDown(page, s.id);
  check("a shape set down is left where it was let go, not moved to a cell", !!sd && !(onCell(sd.x) && onCell(sd.z)), sd ? `(${r2(sd.x)}, ${r2(sd.z)})` : "");
}

const errs = page.errors.filter((e) => !/Failed to load resource|404/.test(e));
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
