// A block picked up and set down again rests on the grid, as it did when first placed
// (Alex, 2026-12-31: moved blocks were left between cells, at any angle).
// Against the real server and app: a saved player places two blocks from the hand, grabs
// one, carries it to a spot between cells facing a slant, turns it, and sets it down; then
// sets it down on the other block. With Snap on a shape rests on the grid too; with the Snap
// switch off (tapped in the held-item bar) shapes and blocks stay where they are let go.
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

// ── Snap on: a shape rests on the grid too (Alex, 2026-12-31) ──
await equip(page, { kind: "shape", shape: { id: "sphere", name: "Sphere" }, color: "#ff8800", size: 1, rotY: 0 });
await face(page, -10.3, g, 8.2, 0.6, 0.8);
await sleep(600);
const s = await place(page);
check("Snap on: a shape placed from the hand is in a cell", !!s && s.type !== "block" && onCell(s.x) && onCell(s.z), s ? `(${s.type} at ${r2(s.x)}, ${r2(s.z)})` : "(nothing placed)");
await page.evaluate(async () => (await import("/src/stores/heldItemStore.ts")).useHeldItemStore.getState().clear());
if (s) {
  await face(page, s.x - 0.6 * 2, g, s.z - 0.8 * 2, 0.6, 0.8);
  await sleep(600);
  check("GRAB picks the shape up", !!(await grab(page, s.id)));
  await face(page, -12.37, g, 3.21, 0.6, 0.8);
  await sleep(1200);
  const sd = await setDown(page, s.id);
  check("Snap on: a shape set down is in a cell", !!sd && onCell(sd.x) && onCell(sd.z), sd ? `(${r2(sd.x)}, ${r2(sd.z)})` : "");

  // ── The Snap switch, in the bar, by tapping: off, things stay where they are let go ──
  await face(page, sd.x - 0.6 * 2, g, sd.z - 0.8 * 2, 0.6, 0.8);
  await sleep(600);
  check("GRAB picks the shape up again", !!(await grab(page, s.id)));
  const btn = await waitFor(() => page.$("#held-snap-btn"), 5000);
  const box = btn ? await btn.boundingBox() : null;
  const vp = page.viewport();
  check("the Snap switch is in the bar, on, and big enough to tap", !!box && (await page.$eval("#held-snap-btn", (b) => b.getAttribute("aria-pressed"))) === "true" && (!vp.hasTouch || (box.width >= 44 && box.height >= 44)), box ? `(${Math.round(box.width)} × ${Math.round(box.height)})` : "(no button)");
  const bar = await page.$eval("#held-item-bar", (b) => { const r = b.getBoundingClientRect(); const cut = [...b.querySelectorAll("button, label")].filter((c) => { const q = c.getBoundingClientRect(); return q.width > 0 && (q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length; return { l: r.left, r: r.right, w: innerWidth, cut, h: r.height }; });
  check("the bar with the switch fits the screen, and no control in it is cut off", bar.l >= 0 && bar.r <= bar.w && bar.cut === 0, `(${Math.round(bar.l)} to ${Math.round(bar.r)} of ${bar.w}, ${Math.round(bar.h)} px tall, ${bar.cut} cut off)`);
  await page.screenshot({ path: `${RIG_DIR}/carry-snap-${size}-switch-on.png` });
  await page.evaluate(() => document.querySelector("#held-snap-btn").click());
  check("a tap turns it off", (await page.$eval("#held-snap-btn", (b) => b.getAttribute("aria-pressed"))) === "false");
  await face(page, -14.41, g, 1.33, 0.6, 0.8);
  await sleep(1200);
  await page.screenshot({ path: `${RIG_DIR}/carry-snap-${size}-switch-off.png` });
  const free = await setDown(page, s.id);
  check("Snap off: the shape stays where it was let go, between cells", !!free && !(onCell(free.x) && onCell(free.z)), free ? `(${r2(free.x)}, ${r2(free.z)})` : "");
}
// Snap off: a block too
await face(page, top.x - 1.7, g, top.z, 1, 0);
await sleep(600);
check("GRAB picks the top block up", !!(await grab(page, a.id)));
await face(page, 5.31, g, -7.77, 0.8, 0.6);
await sleep(1200);
const loose = await setDown(page, a.id);
check("Snap off: a block set down stays between cells", !!loose && !(onCell(loose.x) && onCell(loose.z)), loose ? `(${r2(loose.x)}, ${r2(loose.y)}, ${r2(loose.z)})` : "");
await equip(page, { kind: "block", block: { id: "stone", name: "Stone", color: "#8a8f98" } });
await face(page, 9.27, g, 9.41, 0.6, 0.8);
await sleep(600);
const lb = await place(page);
check("Snap off: a block placed from the hand stays between cells", !!lb && !(onCell(lb.x) && onCell(lb.z)), lb ? `(${r2(lb.x)}, ${r2(lb.y)}, ${r2(lb.z)})` : "(nothing placed)");
check("the hand's bar has the switch too, off", (await page.$eval("#held-snap-btn", (b) => b.getAttribute("aria-pressed")).catch(() => null)) === "false");
const kept = await page.evaluate(() => localStorage.getItem("aweborn.snap"));
check("the choice is kept on this device", kept === "0");
await page.evaluate(() => document.querySelector("#held-snap-btn").click());
const lb2 = await place(page);
check("on again: the next block is in a cell", !!lb2 && onCell(lb2.x) && onCell(lb2.z), lb2 ? `(${r2(lb2.x)}, ${r2(lb2.z)})` : "");
await page.screenshot({ path: `${RIG_DIR}/carry-snap-${size}-hand.png` });

const errs = page.errors.filter((e) => !/Failed to load resource|404/.test(e));
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
