// Space drag-to-steer (2026-12-10): a guest on a touch phone drags on open space and the
// star turns; a quick tap still doesn't; the stick still steers; a drag on the stick area
// isn't doubled. Run against the rig or `npm run dev` + the sync-service.
import { launch, open, waitFor, sleep, RIG_DIR } from "./browser.mjs";

const quat = (page) => page.evaluate(async () => {
  const { flightController } = await import("/src/systems/FlightController.ts");
  const q = flightController.getState().quaternion;
  return [q.x, q.y, q.z, q.w];
});
const angle = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); };
async function drag(page, x0, y0, x1, y1, steps = 12, hold = 40) {
  await page.touchscreen.touchStart(x0, y0);
  for (let i = 1; i <= steps; i++) { await page.touchscreen.touchMove(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await sleep(hold); }
  await sleep(400);
  await page.touchscreen.touchEnd();
  await sleep(400);
}

const browser = await launch();
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
for (const size of ["phone", "small", "landscape"]) {
  const page = await open(browser, undefined, size);
  await waitFor(() => page.$("#touch-btn-thrust, .touch-overlay"), 60000);
  await sleep(1500);
  // Close the first-visit guide if it is showing
  await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  await sleep(300);
  const vp = page.viewport();
  const cx = vp.width / 2, cy = vp.height * 0.42;

  let q0 = await quat(page);
  await page.touchscreen.touchStart(cx, cy); await sleep(60); await page.touchscreen.touchEnd(); await sleep(400);
  let q1 = await quat(page);
  check(`${size}: a tap does not turn the star`, angle(q0, q1) < 0.005, `(${angle(q0, q1).toFixed(4)} rad)`);

  q0 = await quat(page);
  await drag(page, cx - 40, cy, cx + 60, cy);
  q1 = await quat(page);
  const a = angle(q0, q1);
  check(`${size}: a 100 px sideways drag turns the star`, a > 0.6 && a < 1.2, `(${a.toFixed(3)} rad)`); // 0.009 rad/px since 2026-12-21 (touchSteer.ts)

  q0 = await quat(page);
  await drag(page, cx, cy + 40, cx, cy - 40);
  q1 = await quat(page);
  check(`${size}: an 80 px upward drag pitches the star`, angle(q0, q1) > 0.15, `(${angle(q0, q1).toFixed(3)} rad)`);

  await sleep(500);
  q0 = await quat(page); await sleep(500); q1 = await quat(page);
  check(`${size}: the turn stops when the finger lifts`, angle(q0, q1) < 0.005, `(${angle(q0, q1).toFixed(4)} rad)`);

  await page.screenshot({ path: `${RIG_DIR}/space-look-${size}.png` });
  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e)); // the sandbox has no network for fonts or Stripe
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
