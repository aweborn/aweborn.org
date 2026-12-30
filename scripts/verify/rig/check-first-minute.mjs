// The first minute for someone who isn't a gamer (playtest 2026-12-21): the camera starts
// further out, Origin's card arrives far enough back to see the portal whole, THRUST is on
// or off with no brake however the thumb drifts, and the STEER stick and a drag on open
// space turn the star by about the same amount for the same thumb travel.
// Run against the rig or `npm run dev` + the sync-service.
import { launch, open, waitFor, sleep, WEB, RIG_DIR } from "./browser.mjs";

const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const state = (page) => page.evaluate(async () => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const { cameraController: c } = await import("/src/systems/CameraController.ts");
  const { inputManager: im } = await import("/src/systems/InputManager.ts");
  const s = f.getState();
  const a = im.getActions();
  return {
    dist: Math.hypot(s.position.x, s.position.y, s.position.z),
    speed: Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z),
    q: [s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w],
    mode: s.navigationMode, cam: c._currentDistance, camTarget: c._targetDistance,
    thrust: a.thrust, brake: a.brake,
  };
});
const angle = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); };
const rect = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 } : null; }, sel);
// Flight is measured in the game's own 60 Hz ticks, never in wall time: the game steps at most
// four ticks per drawn frame (Scene.tsx), so on a machine that draws a frame or two a second
// "sleep 500 ms" is one frame of flight or none, and four of these checks failed there (2026-12-28)
// while the game was doing the right thing. `ticks` wraps flightController.step once per page and
// keeps, for every tick, whether a turn was asked for and the star's heading after it.
const ticks = (page) => page.evaluate(async () => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  if (!window.__ticks) {
    const log = (window.__ticks = []);
    const step = f.step.bind(f);
    f.step = (input, world) => { const r = step(input, world); log.push({ turn: input.yaw !== 0 || input.pitch !== 0, q: [f.quaternion.x, f.quaternion.y, f.quaternion.z, f.quaternion.w] }); return r; };
  }
  return window.__ticks.length;
});
/** Wait until the game has flown `n` more ticks (and `also`, if given, holds). */
const afterTicks = async (page, n, also = async () => true) => {
  const from = await ticks(page);
  return waitFor(async () => (await ticks(page)) >= from + n && (await also()), 90000, 100);
};
/** The turn made by the first `n` ticks that asked for one, counted from tick `from`; null if there were fewer. */
const turnOver = (page, from, n) => page.evaluate((from, n) => {
  const log = window.__ticks;
  const first = log.findIndex((t, i) => i >= from && t.turn);
  if (first < 0) return null;
  let last = first, seen = 0;
  for (let i = first; i < log.length && seen < n; i++) if (log[i].turn) { last = i; seen++; }
  if (seen < n) return null;
  const a = first > 0 ? log[first - 1].q : null, b = log[last].q;
  if (!a) return null;
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}, from, n);
/** The turn made by every tick from `from` on. */
const turnSince = (page, from) => page.evaluate((from) => {
  const log = window.__ticks;
  if (from < 1 || log.length <= from) return 0;
  const a = log[from - 1].q, b = log[log.length - 1].q;
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}, from);
const pendingDrag = (page) => page.evaluate(async () => {
  const m = await import("/src/systems/TouchInputAdapter.ts");
  const t = Object.values(m).find((v) => v && typeof v === "object" && "_spaceYawPending" in v);
  return t ? Math.abs(t._spaceYawPending) + Math.abs(t._spacePitchPending) : null;
});
const HOLD_TICKS = 30; // MATCH_HOLD_S (0.5 s) at 60 Hz
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const browser = await launch();
for (const size of ["phone", "small"]) {
  const ctx = await browser.createBrowserContext();
  // The player whose first minute of flying this is: the tutorial's steps on the ground are behind them and
  // flying is left (browser.mjs → flyLeft). Origin's card puts them out at the portal, as a first visit always was.
  const page = await open(browser, WEB + "w/" + ORIGIN, size, ctx, { flyLeft: true });
  await waitFor(() => page.$(".touch-overlay"), 60000);
  // Where a card lands is decided once the ladder has been read (sign-in first): wait for the arrival, not a fixed time
  await waitFor(async () => (await state(page)).dist < 20, 60000);
  await sleep(2500);
  await sleep(400);
  const vp = page.viewport();
  let s = await state(page);

  // 1. Start further out
  check(`${size}: the camera starts between Medium (7) and Far (14)`, s.camTarget > 8 && s.camTarget < 12, `(${s.camTarget})`);

  // 2. Origin's card: far enough back that the portal's ring (r = 3) and some sky fit the width
  check(`${size}: the Origin card arrives well back from the portal`, s.dist > 13 && s.dist < 17, `(${s.dist.toFixed(1)} u)`);
  const halfWidthAtPortal = (s.dist + s.cam) * Math.tan(Math.PI / 6) * (vp.width / vp.height);
  const share = 3 / halfWidthAtPortal;
  check(`${size}: the portal's ring takes under two thirds of the screen's width`, share < 0.66, `(${Math.round(share * 100)}%; it was about ${Math.round(100 * 3 / ((7 + 7) * Math.tan(Math.PI / 6) * (vp.width / vp.height)))}% before)`);
  await page.screenshot({ path: `${RIG_DIR}/first-minute-arrival-${size}.png` });

  // 3. THRUST is on or off
  const label = await page.evaluate(() => { const b = document.querySelector("#touch-btn-thrust"); return { text: b?.textContent, aria: b?.getAttribute("aria-label") }; });
  check(`${size}: the THRUST button says nothing about braking`, label.text === "THRUST" && !/brake/i.test(label.aria ?? ""), `(${JSON.stringify(label)})`);
  const t = await rect(page, "#touch-btn-thrust");
  await ticks(page);
  await page.touchscreen.touchStart(t.x, t.y);
  await afterTicks(page, 2, async () => (await state(page)).speed > 1);
  s = await state(page);
  check(`${size}: holding THRUST flies`, s.thrust && !s.brake && s.speed > 1, `(speed ${s.speed.toFixed(1)}, ${s.mode})`);
  for (let i = 1; i <= 8; i++) { await page.touchscreen.touchMove(t.x + i * 2, t.y + i * 10); await sleep(20); } // thumb slides 80 px down
  await afterTicks(page, 6);
  s = await state(page);
  check(`${size}: sliding the thumb down keeps flying, no brake`, s.thrust && !s.brake && s.speed > 1, `(thrust ${s.thrust}, brake ${s.brake}, speed ${s.speed.toFixed(1)})`);
  await page.touchscreen.touchEnd();
  // DRIVE has no coasting: the first tick that sees the button up stops the star. Give it the
  // rest of the frame that was being drawn (at most 4 ticks) and one whole frame more.
  await waitFor(async () => !(await state(page)).thrust, 30000, 50);
  await afterTicks(page, 8);
  s = await state(page);
  check(`${size}: letting go stops the star within 8 ticks (DRIVE, where beginners start)`, !s.thrust && s.mode === "drive" && s.speed < 0.05, `(speed ${s.speed.toFixed(2)}, ${s.mode})`);

  // 4. Stick and drag: the same thumb travel turns the star about the same amount.
  // The stick is a speed, so it is measured over exactly MATCH_HOLD_S of flight (30 ticks that
  // ask for a turn), however long that takes to draw; the drag is an amount, so the finger
  // rests until the game has paid the whole turn out.
  const st = await rect(page, ".touch-joystick-base");
  const travel = Math.round(st.r * 0.6);
  let from = await ticks(page);
  await page.touchscreen.touchStart(st.x, st.y);
  await page.touchscreen.touchMove(st.x + travel, st.y);
  const stickTurn = await waitFor(() => turnOver(page, from, HOLD_TICKS), 120000, 100);
  await page.touchscreen.touchEnd();
  await waitFor(async () => { const n = await ticks(page); await sleep(150); return (await ticks(page)) > n && (await page.evaluate(() => !window.__ticks.at(-1).turn)); }, 30000, 50);
  from = await ticks(page);
  const cx = vp.width / 2, cy = vp.height * 0.4, lead = 14; // the first 12 px only decide tap or drag
  await page.touchscreen.touchStart(cx - lead, cy);
  for (let i = 1; i <= 10; i++) { await page.touchscreen.touchMove(cx - lead + ((lead + travel) * i) / 10, cy); await sleep(30); }
  const paid = await waitFor(async () => (await pendingDrag(page)) === 0 && (await afterTicks(page, 4)), 120000, 100);
  await page.touchscreen.touchEnd();
  await afterTicks(page, 4);
  const dragTurn = await turnSince(page, from);
  const ratio = stickTurn / dragTurn;
  check(`${size}: the drag's whole turn is paid out while the finger rests`, !!paid);
  // The exact rule is shared/touchSteer.test.ts (within MATCH_FACTOR = 1.7); here the stick's smoothing and the frame the finger lands in add a little
  check(`${size}: ${travel} px on the stick for half a second of flight ≈ ${travel} px of drag`, stickTurn !== null && ratio > 0.5 && ratio < 2, `(stick ${stickTurn?.toFixed(2)} rad, drag ${dragTurn.toFixed(2)} rad, ratio ${ratio.toFixed(2)})`);

  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
