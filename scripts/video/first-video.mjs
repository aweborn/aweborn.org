// Aweborn's first gameplay video (task AWE-108, 2026-12-28), drawn frame by frame against the
// local copy of the game (the rig), because the operations server has no graphics card.
// How it works, what it cannot film and what the machine needs: README.md here.
//   RIG_N=7 scripts/verify/rig/up.sh && RIG_N=7 TIER=3 FPS=24 node scripts/video/first-video.mjs   as it was made (780 × 1688)
//   DRAFT=1 FPS=15 ...                             small and quick, to check the flow
//   DSF=2                                          device pixels per CSS pixel (1 in a draft)
//   SCENES=space,world,make,replay,plant           which scenes to draw
//   OUT=<dir>                                      where the pictures go (default: the rig's folder)
import { waitFor, sleep, WEB, RIG_DIR, savedPlayer, enterWorld, standAt, walkTo, api, store } from "../verify/rig/browser.mjs";
import { installWarp, recorder } from "./warp.mjs";
import { launchPhone } from "./launch.mjs";
import { TERRAIN, SKY, GAME } from "./stage.mjs";
import { rmSync } from "node:fs";

const DRAFT = process.env.DRAFT === "1";
const FPS = Number(process.env.FPS ?? (DRAFT ? 6 : 30));
const DSF = Number(process.env.DSF ?? (DRAFT ? 1 : 2));
const TIER = process.env.TIER ?? "2";
const OUT = process.env.OUT ?? `${RIG_DIR}/video-${DRAFT ? "draft" : "final"}`;
const SCENES = (process.env.SCENES ?? "space,world,make,replay,plant").split(",");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
rmSync(OUT, { recursive: true, force: true });

const browser = await launchPhone({ scale: DSF });
const ctx = await browser.createBrowserContext();
const newPage = async (warp) => {
  const p = await ctx.newPage();
  // The stage is set on a small, plain page: at full size this machine draws too slowly to play a match in real time
  // deviceScaleFactor 0: only the size is set here, the scale is the window's own (launch.mjs)
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: warp ? 0 : 1, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem("aweborn.quality", t); } catch {} }, warp ? TIER : "0");
  if (warp) await p.evaluateOnNewDocument(installWarp);
  p.on("pageerror", (e) => log("pageerror", String(e).slice(0, 300)));
  return p;
};
const dismissGuide = (p) => p.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());

// ── Setting the stage, in real time, not filmed ──
const plantAs = async (p, name, color, position) => {
  const r = await api(p, "/api/player/world", { name, color, position });
  if (r.status !== 200) throw new Error(`plant ${name}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data.world.id;
};
// A page opened seconds after the rig starts sometimes never gets its session (seen three times on
// 2026-12-28, not looked into): reload and try again.
const hasSession = async (p) => {
  for (let i = 0; i < 4; i++) {
    const id = await waitFor(() => p.evaluate(async () => { const pl = (await import("/src/lib/player.ts")).getPlayerSnapshot(); return pl && !pl.isGuest ? pl.playerId : null; }), 45000, 1000);
    if (id) return id;
    log("no session yet; reloading the page");
    await p.reload({ waitUntil: "domcontentloaded" });
    await waitFor(() => p.$(".touch-overlay"), 120000);
  }
  return null;
};
// A visitor starts at S looking at Origin (0, 0, 0), 60 u ahead. The server keeps worlds 50 u apart
// (and moves one that is closer), so the stage is laid out with more room than that.
const S = [0, 2, 60];
const M = { x: -46, y: 6, z: 26 };
{
  // The other worlds in view belong to a second local player (a player plants three a day)
  const ctx2 = await browser.createBrowserContext();
  const hand = await ctx2.newPage();
  await hand.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await hand.evaluateOnNewDocument(() => { try { localStorage.setItem("aweborn.quality", "0"); } catch {} });
  await hand.goto(WEB, { waitUntil: "domcontentloaded" });
  await waitFor(() => hand.$(".touch-overlay"), 120000);
  await hasSession(hand);
  log("start", JSON.stringify(await hand.evaluate(async () => { const s = (await import("/src/systems/FlightController.ts")).flightController.getState(); return [s.position.x, s.position.y, s.position.z, s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w]; })));
  await savedPlayer(hand);
  await plantAs(hand, "Lantern Reef", "#3fa7d6", { x: 48, y: 14, z: 20 });
  await plantAs(hand, "Ember Hollow", "#ff7b54", { x: -30, y: -12, z: -46 });
  await plantAs(hand, "Quiet Harbor", "#b58cff", { x: 38, y: 22, z: -44 });
  await ctx2.close();
}
const setup = await newPage(false);
await setup.goto(WEB, { waitUntil: "domcontentloaded" });
await waitFor(() => setup.$(".touch-overlay"), 120000);
await hasSession(setup);
await savedPlayer(setup);
const meadow = await plantAs(setup, "Meadow of First Light", "#58b368", M);
log("worlds planted; meadow", meadow, (await api(setup, "/api/player/world/game", { worldId: meadow, game: GAME })).status);
await enterWorld(setup, meadow);
await dismissGuide(setup);
await setup.evaluate(async (terrain, sky) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  (await import("/src/stores/worldStore.ts")).setVoxelTerrain(doc, terrain, sky);
}, TERRAIN, SKY);
await sleep(6000);
if (SCENES.includes("replay")) {
  // One real race against an NPC, so the video has a replay to show. It is played in real time, and on a
  // busy machine it can fail (the server puts back a player whose page stalls): then the replay scene is left out.
  try {
    const match = (fn, ...args) => store(setup, "lib/match", "useMatchStore", fn, ...args);
    const ground = await setup.evaluate(async () => (await import("/src/systems/InteriorController.ts")).interiorController.state.y);
    await waitFor(() => match((s) => s.lobby?.ready === true), 30000);
    await standAt(setup, 0, ground, 11.5);
    const sheet = await waitFor(async () => { if (!(await setup.$("#lobby-sheet"))) await setup.evaluate(() => document.querySelector("#lobby-chip")?.click()); return setup.$("#lobby-play-now"); }, 40000, 600);
    log("play now offered", Boolean(sheet));
    await setup.evaluate(() => document.querySelector("#lobby-play-now")?.click());
    log("match started", JSON.stringify(await waitFor(() => match((s) => s.playing && s.playing.roster.map((x) => `${x.name}:${x.kind}`)), 40000)));
    await waitFor(() => match((s) => s.snap?.phase === "playing"), 30000);
    const at = await setup.evaluate(async () => (await import("/src/systems/InteriorController.ts")).interiorController.state);
    // The walk is not waited for: the NPCs end the race on their own, and a walk that the server keeps
    // putting back would never finish. It stops when this page is closed.
    (async () => { await walkTo(setup, at.x * 0.3, at.y, -6, 3.5); await walkTo(setup, 0, at.y, -13, 3.5); })().catch(() => {});
    const ended = await waitFor(() => match((s) => s.ended && { winner: s.ended.result.winner }), 90000);
    log("match ended", JSON.stringify(ended));
    if (!ended) throw new Error("the race did not end");
    await sleep(1500);
  } catch (e) {
    log("!! the race could not be played; the replay scene is left out:", String(e).slice(0, 160));
    SCENES.splice(SCENES.indexOf("replay"), 1);
  }
}
await setup.close();

// ── The filmed page ──
const page = await newPage(true);
const cdp = await page.createCDPSession();
const pts = new Map(); let nextTouch = 1;
const sendTouch = (type) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...pts.values()] });
const T = {
  async down(x, y) { const id = nextTouch++; pts.set(id, { x, y, id }); await sendTouch("touchStart"); return id; },
  async move(id, x, y) { pts.set(id, { x, y, id }); await sendTouch("touchMove"); },
  async up(id) { pts.delete(id); await sendTouch("touchEnd"); },
};
const rect = (sel, nth = 0) => page.evaluate((s, n) => { const el = document.querySelectorAll(s)[n]; if (!el) return null; el.scrollIntoView?.({ block: "nearest" }); const r = el.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null; }, sel, nth);
const byText = (sel, re) => page.evaluate((s, src) => { const re = new RegExp(src, "i"); const el = [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null && re.test((e.getAttribute("aria-label") ?? "") + " " + e.textContent)); if (!el) return null; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel, re.source);

await page.goto(WEB + "w/" + meadow, { waitUntil: "domcontentloaded" });
await waitFor(() => page.$(".touch-overlay"), 120000);
await sleep(DRAFT ? 6000 : 12000);
await dismissGuide(page);
// Out into space, a little way back from the Meadow and facing it (the other worlds lie beyond it)
await page.evaluate(async () => { const u = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState(); if (u.activeWorldId) u.exitWorld(true); });
await sleep(3000);
await page.evaluate(async (S, look) => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const V = f.position.constructor, Q = f.quaternion.constructor;
  const dir = new V(look.x - S[0], look.y - S[1], look.z - S[2]).normalize();
  f.reset(new V(S[0], S[1], S[2]), new Q().setFromUnitVectors(new V(0, 0, -1), dir));
}, S, { x: -20, y: 3, z: 12 });
await sleep(DRAFT ? 3000 : 6000);
await dismissGuide(page);
await sleep(1000);
const rec = await recorder(page, OUT, FPS);
await rec.freeze();
await rec.skip(0.5);
const marks = [];
const mark = (name) => { marks.push([name, rec.frames]); log(`── ${name} at frame ${rec.frames} (${(rec.frames / FPS).toFixed(1)} s)`); };

/** The progress toast sits on the chips: tap it away first. */
async function clearToast() { if (await rect("#progress-toast-close")) { await tap("#progress-toast-close"); await rec.seconds(0.3); } }
/** Tap at a point or a selector: finger down for a few frames, then up. */
async function tap(target, hold = 0.12) {
  if (target !== "#progress-toast-close" && (await rect("#progress-toast-close"))) { await tap("#progress-toast-close"); await rec.seconds(0.35); }
  const at = typeof target === "string" ? await rect(target) : target;
  if (!at) { log("  !! nothing to tap:", target); return false; }
  const id = await T.down(at.x, at.y);
  await rec.seconds(hold);
  await T.up(id);
  await rec.seconds(0.1);
  return true;
}
/** Hold a stick (its nth base on screen) along a path of [dx, dy, seconds] legs, in shares of its radius. */
async function stick(nth, legs, alongside) {
  await clearToast();
  const base = await rect(".touch-joystick-base", nth);
  if (!base) { log("  !! no stick", nth); return; }
  const R = base.w / 2;
  const id = await T.down(base.x, base.y);
  let px = 0, py = 0;
  for (const [dx, dy, secs] of legs) {
    await rec.seconds(secs, async (i, n) => {
      const k = Math.min(1, (i + 1) / Math.max(1, Math.min(n, FPS * 0.25))); // ease onto the new deflection over a quarter second
      await T.move(id, base.x + (px + (dx - px) * k) * R, base.y + (py + (dy - py) * k) * R);
      if (alongside) await alongside(i);
    });
    px = dx; py = dy;
  }
  await T.up(id);
}
const flight = () => page.evaluate(async () => {
  const s = (await import("/src/systems/FlightController.ts")).flightController.getState();
  return { p: [s.position.x, s.position.y, s.position.z].map((v) => Math.round(v * 10) / 10), speed: Math.round(Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) * 10) / 10 };
});
const me = () => page.evaluate(async () => { const s = (await import("/src/systems/InteriorController.ts")).interiorController.state; return { x: +s.x.toFixed(1), y: +s.y.toFixed(1), z: +s.z.toFixed(1), fx: +s.fx.toFixed(2), fz: +s.fz.toFixed(2), grounded: s.grounded }; });
const visible = () => page.evaluate(() => [...document.querySelectorAll("button, [role=button]")].filter((b) => b.offsetParent !== null).map((b) => `${b.id ? "#" + b.id : "." + String(b.className).split(" ")[0]} ${(b.getAttribute("aria-label") ?? b.textContent).trim().slice(0, 28)}`).join(" | "));

if (SCENES.includes("space")) {
  mark("space: arriving");
  log("  flight", JSON.stringify(await flight()));
  await rec.seconds(2.5);
  mark("space: steering");
  await stick(0, [[0.9, 0, 1.3], [0, 0, 0.3], [-0.9, -0.15, 1.3], [0, 0, 0.4]]);
  // a drag on open space turns too
  { const id = await T.down(120, 330); await rec.seconds(0.9, (i, n) => T.move(id, 120 + (150 * (i + 1)) / n, 330 + (40 * (i + 1)) / n)); await T.up(id); }
  { const id = await T.down(270, 370); await rec.seconds(0.9, (i, n) => T.move(id, 270 - (150 * (i + 1)) / n, 370 - (40 * (i + 1)) / n)); await T.up(id); }
  await rec.seconds(0.4);
  mark("space: turning to the Meadow");
  const err = () => page.evaluate(async (id) => {
    const s = (await import("/src/systems/FlightController.ts")).flightController.getState();
    const M = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(id).resolvedPosition;
    const V = s.position.constructor;
    const d = new V(M.x - s.position.x, M.y - s.position.y, M.z - s.position.z);
    const dist = d.length();
    d.applyQuaternion(s.quaternion.clone().invert());
    return { yaw: Math.atan2(d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)), dist };
  }, meadow);
  const base = await rect(".touch-joystick-base", 0);
  const R = base.w / 2;
  const e0 = await err();
  const sid = await T.down(base.x, base.y);
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const push = (e) => Math.abs(e) < 0.006 ? 0 : Math.sign(e) * Math.max(0.22, Math.min(1, Math.abs(e) / 0.45));
  // Stick right turns right and stick up lifts the nose (shared/sim/flight.ts). An earlier version
  // learned the signs by trying; at 24 fps it talked itself into the wrong one and flew off.
  const aim = async () => {
    const e = await err();
    const near = e.dist < 9; // close in, the angle swings fast: fly straight
    await T.move(sid, base.x + (near ? 0 : clamp(push(e.yaw)) * R), base.y + (near ? 0 : clamp(-push(e.pitch)) * R));
    return e;
  };
  let e = e0;
  for (let i = 0; i < FPS * 6 && (Math.abs(e.yaw) > 0.02 || Math.abs(e.pitch) > 0.02 || i < FPS * 0.5); i++) { e = await aim(); await rec.frames_(1); }
  log("  aimed", JSON.stringify(e));
  if (Math.abs(e.yaw) > 0.06 || Math.abs(e.pitch) > 0.06) throw new Error("the star did not turn to the Meadow: " + JSON.stringify(e));
  mark("space: thrust");
  const th = await rect("#touch-btn-thrust");
  const id = await T.down(th.x, th.y);
  for (let i = 0; i < FPS * 8 && e.dist > 2.4; i++) { e = await aim(); await rec.frames_(1); }
  await T.up(id);
  await T.up(sid);
  log("  arrived", JSON.stringify(await err()), JSON.stringify(await flight()));
  await rec.seconds(1.0);
  log("  flight", JSON.stringify(await flight()), "|", await visible());
}
if (SCENES.includes("world") || SCENES.includes("make") || SCENES.includes("replay")) {
  mark("world: entering");
  if (!(await tap("#touch-btn-enter", 0.2))) await page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().enterWorld(id), meadow);
  await rec.seconds(0.6);
  let inside = await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId);
  if (!inside) { log("  !! the Enter button did not take us in; entering by the store"); await page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().enterWorld(id), meadow); }
  await waitFor(() => page.evaluate(async () => (await import("/src/stores/worldStore.ts")).useWorldStore.getState().loaded === true), 60000);
  await sleep(4000); // the ground is meshed off the clock
  await rec.seconds(2.5);
  await dismissGuide(page);
  log("  inside", JSON.stringify(await me()), "|", await visible());
}
if (SCENES.includes("world")) {
  mark("world: looking around");
  await stick(1, [[0.75, 0, 1.6], [0, 0, 0.3], [-0.75, -0.1, 2.6], [0, 0, 0.3], [0.75, 0.1, 1.0], [0, 0, 0.2]]);
  mark("world: walking");
  await stick(0, [[0.85, -0.5, 1.3], [0, -1, 2.2], [-0.5, -0.8, 0.8], [0, 0, 0.2]]);
  mark("world: jetpack");
  const j = await rect("#touch-btn-brake");
  if (j) { const id = await T.down(j.x, j.y); await rec.seconds(0.25); await T.up(id); await rec.seconds(0.15); const id2 = await T.down(j.x, j.y); await rec.seconds(1.6); await T.up(id2); }
  await rec.seconds(1.4);
  log("  after the walk", JSON.stringify(await me()));
}
if (SCENES.includes("make")) {
  mark("make: the Library");
  await tap("#touch-dock-make");
  await rec.seconds(1.0);
  await tap(await byText(".library-block, button", /^\s*Brick/));
  await rec.seconds(0.8);
  const close = await byText("button", /Close library/);
  if (close) { await tap(close); await rec.seconds(0.5); }
  mark("make: placing");
  for (let i = 0; i < 4; i++) {
    await tap("#touch-btn-place");
    await rec.seconds(0.5);
    if (i < 3) await stick(0, [[i % 2 ? -0.8 : 0.8, -0.3, 0.5], [0, 0, 0.15]]);
  }
  await rec.seconds(0.8);
  log("  objects", await page.evaluate(async () => (await import("/src/stores/worldStore.ts")).useWorldStore.getState().liveObjects.size));
}
if (SCENES.includes("replay")) {
  mark("replay: finding it");
  if (await rect("#held-clear-btn")) { await tap("#held-clear-btn"); await rec.seconds(0.3); }
  const sheetOpen = () => store(page, "lib/matchView", "useViewStore", (s) => s.sheet);
  await tap("#watch-chip");
  await rec.seconds(0.5);
  if (!(await sheetOpen())) { log("  the watch sheet did not open; tapping again"); await tap("#watch-chip"); await rec.seconds(0.5); }
  await tap("#watch-tab-finished");
  await sleep(1500);
  await rec.seconds(0.9);
  await tap(".watch-sheet .watch-row");
  await waitFor(() => store(page, "lib/matchView", "useViewStore", (s) => s.replay?.id).catch(() => null), 15000);
  await sleep(1000);
  mark("replay: playing");
  // Only the replay's own strip is filmed. Flown in, the racers showed as name tags with no bodies
  // on this local copy (not looked into), so the camera stays with the player.
  await rec.seconds(3.4);
  if (await rect("#watch-replay-close")) await tap("#watch-replay-close");
  await rec.seconds(0.7);
  log("  after the replay", JSON.stringify(await me()), "|", await visible());
}
if (SCENES.includes("plant")) {
  mark("plant: back to space");
  const inside = await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId);
  if (inside) {
    const pill = await rect("#mana-pill");
    const id = await T.down(pill.x, pill.y);
    await rec.seconds(1.6);
    await T.up(id);
    await rec.seconds(0.5);
    if (await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId)) {
      log("  !! holding the chip did not leave; leaving by the store");
      await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));
    }
    await sleep(3000);
    await rec.seconds(2.0);
  }
  log("  in space |", await visible());
  await clearToast();
  mark("plant: the sheet");
  await tap("#touch-dock-plant");
  await rec.seconds(1.2);
  const name = await rect(".plant-sheet input[type=text], #plant-name, input[placeholder*='Ember']");
  if (name) {
    await tap(name);
    for (const ch of "Starlit Garden") { await page.keyboard.type(ch); await rec.frames_(Math.max(1, Math.round(FPS / 12))); }
    await rec.seconds(0.6);
  } else log("  !! no name field");
  await tap("#plant-submit", 0.2);
  await sleep(2500);
  // Cut: the sheet that follows shows the new world's link, which on this local copy is a localhost
  // address. It is closed off camera ("Keep flying") and the film goes on with the world in the sky.
  await rec.skip(0.4);
  log("  after planting |", await visible());
  await page.evaluate(() => (document.querySelector("#plant-done") ?? document.querySelector("#plant-close"))?.click());
  await rec.skip(0.6);
  mark("end: the cosmos");
  await rec.seconds(4.5);
}
mark("end");
console.log("MARKS", JSON.stringify(marks));
console.log(`${rec.frames} frames = ${(rec.frames / FPS).toFixed(1)} s at ${FPS} fps in ${OUT}`);
await browser.close();
