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
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const browser = await launch();
for (const size of ["phone", "small"]) {
  const ctx = await browser.createBrowserContext();
  const page = await open(browser, WEB + "w/" + ORIGIN, size, ctx);
  await waitFor(() => page.$(".touch-overlay"), 60000);
  await sleep(2500);
  await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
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
  await page.touchscreen.touchStart(t.x, t.y);
  await sleep(500);
  s = await state(page);
  check(`${size}: holding THRUST flies`, s.thrust && !s.brake && s.speed > 1, `(speed ${s.speed.toFixed(1)}, ${s.mode})`);
  for (let i = 1; i <= 8; i++) { await page.touchscreen.touchMove(t.x + i * 2, t.y + i * 10); await sleep(20); } // thumb slides 80 px down
  await sleep(300);
  s = await state(page);
  check(`${size}: sliding the thumb down keeps flying, no brake`, s.thrust && !s.brake && s.speed > 1, `(thrust ${s.thrust}, brake ${s.brake}, speed ${s.speed.toFixed(1)})`);
  await page.touchscreen.touchEnd();
  await sleep(400);
  s = await state(page);
  check(`${size}: letting go stops the star (DRIVE, where beginners start)`, !s.thrust && s.mode === "drive" && s.speed < 0.05, `(speed ${s.speed.toFixed(2)}, ${s.mode})`);

  // 4. Stick and drag: the same thumb travel turns the star about the same amount
  const st = await rect(page, ".touch-joystick-base");
  const travel = Math.round(st.r * 0.6);
  let q0 = (await state(page)).q;
  await page.touchscreen.touchStart(st.x, st.y);
  await page.touchscreen.touchMove(st.x + travel, st.y);
  await sleep(500);
  await page.touchscreen.touchEnd();
  await sleep(300);
  const stickTurn = angle(q0, (await state(page)).q);
  q0 = (await state(page)).q;
  const cx = vp.width / 2, cy = vp.height * 0.4, lead = 14; // the first 12 px only decide tap or drag
  await page.touchscreen.touchStart(cx - lead, cy);
  for (let i = 1; i <= 10; i++) { await page.touchscreen.touchMove(cx - lead + ((lead + travel) * i) / 10, cy); await sleep(30); }
  await sleep(400);
  await page.touchscreen.touchEnd();
  await sleep(300);
  const dragTurn = angle(q0, (await state(page)).q);
  const ratio = stickTurn / dragTurn;
  // The exact rule is shared/touchSteer.test.ts; here the hold time is only as exact as a headless browser's clock
  check(`${size}: ${travel} px on the stick for half a second ≈ ${travel} px of drag`, ratio > 0.5 && ratio < 2, `(stick ${stickTurn.toFixed(2)} rad, drag ${dragTurn.toFixed(2)} rad, ratio ${ratio.toFixed(2)})`);

  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
