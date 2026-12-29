// The pointer to the locked world (playtest 2026-12-21, item 6; a proposal on a branch).
// A saved player plants a world near Origin; a first-time visitor then opens Origin's card.
// A second saved player, with 18+ content on, plants an 18+ world nearer to Origin than that.
// Checked at four screen sizes: the visitor's lock goes to the world they can enter, not to
// Origin and not to the nearer 18+ world; with the world out of view an arrow sits on the
// side to turn toward, inside the screen and clear of the rest of the HUD; facing the world
// the arrow is gone and the larger marker is on it; and with the star stopped and turning by
// a drag, the arrow and the marker on the page keep up with the lock, frame by frame; and
// flying at a steady speed with one control held, the distance under the arrow and on the
// target chip keeps counting (2026-12-23: it stood still until the next key press).
// Run against the rig (`scripts/verify/rig/up.sh`) or `npm run dev` + the sync-service.
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, api, WEB, RIG_DIR } from "./browser.mjs";

const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const WORLD_AT = { x: 45, y: 12, z: -40 };
const ADULT_AT = { x: -20, y: 6, z: 18 }; // nearer to Origin than the world above
const SIZES = (process.env.VP ?? "phone,small,landscape,desktop").split(",");
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

/** Turn the star so the world is `where` relative to its nose, and stop it. */
const face = (page, where) => page.evaluate(async (where) => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const { warpSystem } = await import("/src/systems/WarpSystem.ts");
  const V = f.position.constructor, Q = f.quaternion.constructor; // three's classes, without importing three here
  // Where the lock really is: the server may have moved the world from where it was planted
  const to = warpSystem.getState().lockedTargetPosition.clone().sub(f.position).normalize();
  const side = new V().crossVectors(to, new V(0, 1, 0)).normalize(); // the world's right when facing it
  const nose = where === "ahead" ? to : where === "behind" ? to.clone().negate() : where === "right" ? side.clone().negate() : side;
  f.reset(f.position.clone(), new Q().setFromUnitVectors(new V(0, 0, -1), nose)); // the star's nose is -z
  // Put the camera behind the star at once: at the rig's few frames a second its swing takes many seconds
  (await import("/src/systems/TeleportSystem.ts")).teleportSystem.requestSnap();
}, where);

const hud = (page) => page.evaluate(async () => {
  const { warpSystem } = await import("/src/systems/WarpSystem.ts");
  const w = warpSystem.getState();
  const box = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r && r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; };
  const arrow = box(".hud-target-pointer-arrow"), label = box(".hud-target-pointer-label");
  return {
    locked: w.lockedTarget?.id ?? null, name: w.lockedTarget?.name ?? null, newcomer: w.newcomer, angle: w.targetPointerAngle,
    arrow, label, labelText: document.querySelector(".hud-target-pointer-label")?.textContent ?? null,
    labelFont: label ? parseFloat(getComputedStyle(document.querySelector(".hud-target-pointer-label")).fontSize) : null,
    big: !!document.querySelector(".hud-lock-indicator--newcomer"), marker: box(".hud-lock-diamond"), diamond: !!document.querySelector(".hud-lock-diamond"),
    others: {
      radar: box("#radar"), stick: box(".touch-joystick-base"), thrust: box("#touch-btn-thrust"),
      chip: box("#hud-target-chip"), guide: box("#tutorial-card"), mode: box("#touch-btn-mode"), warp: box("#touch-btn-warp"),
      speed: box(".hud-speed"), dock: box(".touch-dock"), keys: box(".hud-keyboard"),
    },
  };
});
/** Software Chrome is slow: wait until the arrow has stopped moving. */
const settled = async (page) => {
  let last = "x", same = 0, h = null;
  for (let i = 0; i < 60 && same < 3; i++) {
    await sleep(500);
    h = await hud(page);
    const now = h.angle == null ? "none" : h.angle.toFixed(1) + (h.arrow ? `${Math.round(h.arrow.l / 4)},${Math.round(h.arrow.t / 4)}` : "");
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return h;
};
const overlap = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

const browser = await launch();

// A saved player plants the world the visitor should be pointed to
const makerCtx = await browser.createBrowserContext();
const maker = await open(browser, WEB, "phone", makerCtx);
await savedPlayer(maker);
const worldId = await plantWorld(maker, "Near World", WORLD_AT);
console.log(`planted ${worldId} at ${JSON.stringify(WORLD_AT)} (${Math.hypot(WORLD_AT.x, WORLD_AT.y, WORLD_AT.z).toFixed(0)} u from Origin)`);
await makerCtx.close();

// An 18+ world, nearer: a first-time visitor's door is shut, so it must be passed over
const adaCtx = await browser.createBrowserContext();
const ada = await open(browser, WEB, "phone", adaCtx);
await savedPlayer(ada);
const door = await api(ada, "/api/player/door", { show: true });
const adult = await api(ada, "/api/player/world", { name: "Velvet Rig", color: "#aa3366", position: ADULT_AT, adult: true });
check("an 18+ world is planted nearer to Origin", door.data?.show === true && adult.status === 200 && adult.data?.world?.tier === "adult",
  `(${adult.status}, ${Math.hypot(ADULT_AT.x, ADULT_AT.y, ADULT_AT.z).toFixed(0)} u from Origin)`);
await adaCtx.close();

/**
 * Star stopped, turning by a drag: every frame, compare what the lock system says with what
 * the page shows (the arrow's rotate(), the marker's left / top), allowing one frame. At the
 * moment the arrow or the marker appears or goes, React draws it a few frames later, so a
 * short stretch out of step is let through (up to 5 frames, or up to 150 ms); a longer one
 * is the fault this step is for.
 */
const startCompare = (page) => page.evaluate(async () => {
  const { warpSystem } = await import("/src/systems/WarpSystem.ts");
  const want = () => {
    const w = warpSystem.getState();
    const shown = (w.phase === "locked" || w.phase === "charging") && w.targetScreenPos;
    return { arrow: w.targetPointerAngle == null ? null : [w.targetPointerAngle], marker: shown ? [w.targetScreenPos.x, w.targetScreenPos.y] : null };
  };
  // The browser rounds what it stores in a style, so compare numbers, not text
  const nums = (text) => (text.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
  const same = (a, b) => (a == null || b == null ? a == null && b == null : a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.01));
  const c = (window.__cmp = { frames: 0, arrowBad: 0, markerBad: 0, arrowRun: 0, markerRun: 0, arrowLong: 0, markerLong: 0, arrowMs: 0, markerMs: 0, arrowFrames: 0, markerFrames: 0, stop: false });
  let prev = want(), aRun = 0, mRun = 0, aSince = 0, mSince = 0;
  const tick = (t) => {
    if (c.stop) return;
    const now = want();
    const a = document.querySelector(".hud-target-pointer-arrow");
    const m = document.querySelector(".hud-crosshair");
    const arrow = a ? nums(a.style.transform) : null;
    const marker = m && m.style.left ? [...nums(m.style.left), ...nums(m.style.top)] : null;
    c.frames++;
    if (now.arrow) c.arrowFrames++;
    if (now.marker) c.markerFrames++;
    // A stretch out of step is too long once it is past 5 frames and past 150 ms; counted once
    if (same(arrow, now.arrow) || same(arrow, prev.arrow)) aRun = 0;
    else {
      if (aRun === 0) aSince = t;
      c.arrowBad++; c.arrowRun = Math.max(c.arrowRun, ++aRun); c.arrowMs = Math.max(c.arrowMs, Math.round(t - aSince));
      if (aRun === 6 && t - aSince > 150) c.arrowLong++; else if (aRun > 6 && t - aSince > 150 && c.arrowLong === 0) c.arrowLong++;
    }
    if (same(marker, now.marker) || same(marker, prev.marker)) mRun = 0;
    else {
      if (mRun === 0) mSince = t;
      c.markerBad++; c.markerRun = Math.max(c.markerRun, ++mRun); c.markerMs = Math.max(c.markerMs, Math.round(t - mSince));
      if (mRun === 6 && t - mSince > 150) c.markerLong++; else if (mRun > 6 && t - mSince > 150 && c.markerLong === 0) c.markerLong++;
    }
    prev = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const stopCompare = (page) => page.evaluate(() => { window.__cmp.stop = true; return window.__cmp; });
/** Drag on open sky, left then right, about `ms` in all. Touch where there is touch, the mouse on a desktop. */
const dragTurn = async (page, vw, vh, touch, ms = 5000) => {
  const y = Math.round(vh * 0.5), x0 = Math.round(vw * 0.5), reach = Math.round(Math.min(vw * 0.3, 160));
  const steps = 24, pause = ms / (steps * 2);
  if (touch) await page.touchscreen.touchStart(x0, y); else { await page.mouse.move(x0, y); await page.mouse.down(); }
  for (let i = 1; i <= steps * 2; i++) {
    const t = i <= steps ? -i / steps : -1 + (2 * (i - steps)) / steps; // out to the left, then across to the right
    const x = x0 + Math.round(t * reach);
    if (touch) await page.touchscreen.touchMove(x, y); else await page.mouse.move(x, y);
    await sleep(pause);
  }
  if (touch) await page.touchscreen.touchEnd(); else await page.mouse.up();
};

/**
 * Flying at a steady speed: every frame, compare the distance the page shows (under the
 * arrow, and on the target chip) with the real distance to the lock, as the HUD words it,
 * for this frame or the one before. In DRIVE the speed under THRUST is one fixed number, so
 * no store changes while the control is held: a HUD that waits for a React redraw shows the
 * same distance until the next key press. More than 2 frames in a row out of step is that fault.
 */
const startDistanceCompare = (page) => page.evaluate(async () => {
  const { warpSystem } = await import("/src/systems/WarpSystem.ts");
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const real = () => { const p = warpSystem.getState().lockedTargetPosition; return p ? p.distanceTo(f.position) : null; };
  const words = (d) => (d == null ? null : `${d < 1000 ? d.toFixed(1) : Math.round(d).toLocaleString()} u`); // HUD.tsx formatDistance
  const d0 = real();
  const c = (window.__dist = { frames: 0, from: d0, to: d0, speeds: [], arrow: { seen: 0, bad: 0, run: 0, first: null, last: null }, chip: { seen: 0, bad: 0, run: 0, first: null, last: null }, stop: false });
  const runs = { arrow: 0, chip: 0 };
  let prev = words(d0);
  const tick = () => {
    if (c.stop) return;
    const d = real(), now = words(d);
    c.frames++; c.to = d;
    const speed = f.getState().speed.toFixed(3);
    if (!c.speeds.includes(speed)) c.speeds.push(speed);
    for (const [k, sel] of [["arrow", ".hud-target-pointer-distance"], ["chip", "#hud-target-chip .hud-target-distance"]]) {
      const text = document.querySelector(sel)?.textContent?.trim() ?? null;
      if (text == null) continue;
      c[k].seen++; c[k].first ??= text; c[k].last = text;
      if (text === now || text === prev) runs[k] = 0;
      else { c[k].bad++; c[k].run = Math.max(c[k].run, ++runs[k]); }
    }
    prev = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const stopDistanceCompare = (page) => page.evaluate(() => { window.__dist.stop = true; return window.__dist; });

for (const size of SIZES) {
  const ctx = await browser.createBrowserContext();
  // New, with flying left to do: out at the portal with the tutorial's card up (where a first-timer used to start)
  const page = await open(browser, WEB + "w/" + ORIGIN, size, ctx, { flyLeft: true });
  const [vw, vh] = [page.viewport().width, page.viewport().height];
  await waitFor(() => page.$(".canvas-container canvas"), 60000);

  // The lock: a first-time visitor is pointed at the world, not at Origin beside them
  const locked = await waitFor(async () => { const h = await hud(page); return h.name === "Near World" ? h : null; }, 60000);
  let h = locked || (await hud(page));
  check(`${size}: a first-time visitor's lock is the nearest world they can enter: not Origin, not the nearer 18+ world`, h.name === "Near World" && h.newcomer, `(locked on ${h.name}, newcomer ${h.newcomer})`);

  for (const where of ["behind", "right", "left"]) {
    await face(page, where);
    h = await settled(page);
    const a = h.arrow;
    check(`${size}: world ${where} → an arrow shows`, !!a && h.angle != null, a ? `(at ${Math.round((a.l + a.r) / 2)}, ${Math.round((a.t + a.b) / 2)})` : "(no arrow)");
    if (!a) continue;
    check(`${size}: world ${where} → arrow and label are inside the screen`,
      a.l >= 0 && a.t >= 0 && a.r <= vw && a.b <= vh && h.label && h.label.l >= 0 && h.label.r <= vw && h.label.b <= vh,
      `(arrow ${JSON.stringify(a)}, label ${JSON.stringify(h.label)})`);
    const hits = Object.entries(h.others).filter(([, b]) => overlap(a, b) || overlap(h.label, b)).map(([k]) => k);
    check(`${size}: world ${where} → clear of the rest of the HUD`, hits.length === 0, hits.length ? `(covers ${hits.join(", ")})` : "");
    const cx = (a.l + a.r) / 2;
    if (where === "right") check(`${size}: world right → the arrow is on the right edge`, cx > vw * 0.6, `(x ${Math.round(cx)} of ${vw})`);
    if (where === "left") check(`${size}: world left → the arrow is on the left edge`, cx < vw * 0.4, `(x ${Math.round(cx)} of ${vw})`);
    if (where === "left") {
      // The guide steps aside for an arrival notice; the sweep below needs it on the page
      await waitFor(() => page.$("#tutorial-card"), 30000);
      // Every direction, not only the three the world happens to be in: where the arrow and its
      // label would sit for each of 72 directions, against the HUD's parts as they are on this page
      const sweep = await page.evaluate(async () => {
        const tp = await import("/shared/targetPointer.ts");
        const touch = document.documentElement.classList.contains("touch-ui");
        const [w, hgt] = [window.innerWidth, window.innerHeight];
        const box = tp.pointerBox(w, hgt, touch);
        const lr = document.querySelector(".hud-target-pointer-label").getBoundingClientRect();
        const parts = ["#radar", ".hud-speed", "#hud-target-chip", "#tutorial-card", ".touch-joystick-base", "#touch-btn-thrust", "#touch-btn-mode", "#touch-btn-warp", ".touch-dock", ".hud-keyboard", ".hud-top-left", ".hud-top-right"]
          .map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r && r.width);
        const hit = (a, r) => a.l < r.right && a.r > r.left && a.t < r.bottom && a.b > r.top;
        const bad = [];
        for (let i = 0; i < 72; i++) {
          const p = tp.pointerSpot((i / 72) * Math.PI * 2, box);
          const arrow = { l: p.x - tp.POINTER_REACH, r: p.x + tp.POINTER_REACH, t: p.y - tp.POINTER_REACH, b: p.y + tp.POINTER_REACH };
          const left = p.x < w / 3 ? p.x - 14 : p.x > (w * 2) / 3 ? p.x + 14 - lr.width : p.x - lr.width / 2; // as index.css places it
          const label = { l: left, r: left + lr.width, t: p.y + 20, b: p.y + 20 + lr.height };
          for (const [s, r] of parts) if (hit(arrow, r) || hit(label, r)) bad.push(`${i * 5}° ${s}`);
          if (arrow.l < 0 || arrow.t < 0 || arrow.r > w || arrow.b > hgt || label.l < 0 || label.r > w || label.b > hgt) bad.push(`${i * 5}° off screen`);
        }
        return { bad, parts: parts.map(([s]) => s) };
      });
      check(`${size}: in every direction the arrow and its label are inside the screen and clear of the HUD`, sweep.bad.length === 0 && sweep.parts.includes("#tutorial-card"),
        sweep.bad.length ? `(${sweep.bad.slice(0, 4).join("; ")}${sweep.bad.length > 4 ? ` and ${sweep.bad.length - 4} more` : ""})` : `(against ${sweep.parts.length} parts, the guide ${sweep.parts.includes("#tutorial-card") ? "among them" : "MISSING"})`);
    }
    check(`${size}: world ${where} → no lock marker floats in the middle of the screen`, !h.diamond);
    if (where === "behind") {
      check(`${size}: the label names the world and its distance, 14 px or more`, /Near World/.test(h.labelText ?? "") && /\d/.test(h.labelText ?? "") && h.labelFont >= 14, `("${h.labelText}", ${h.labelFont} px)`);
    }
    await page.screenshot({ path: `${RIG_DIR}/world-pointer-${where}-${size}.png` });
  }

  await face(page, "ahead");
  h = await settled(page);
  const m = h.marker;
  check(`${size}: facing the world → no arrow, and the larger marker is on it, inside the screen`,
    !h.arrow && h.angle == null && h.big && m && m.l >= 0 && m.t >= 0 && m.r <= vw && m.b <= vh, `(arrow ${!!h.arrow}, marker ${JSON.stringify(m)})`);
  // Not a failure of the pointer: the controls guide sits where a world dead ahead shows. Reported so it is seen.
  if (overlap(m, h.others.guide)) console.log(`note ${size}: the controls guide covers the marker on the world ahead (guide ${JSON.stringify(h.others.guide)})`);
  await page.screenshot({ path: `${RIG_DIR}/world-pointer-ahead-guide-${size}.png` });
  await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  await sleep(1500);
  await page.screenshot({ path: `${RIG_DIR}/world-pointer-ahead-${size}.png` });

  // Stopped and turning: the page keeps up with the lock. Once from facing the world (the
  // marker, then the arrow as it leaves the view), once from facing away (the arrow).
  const touch = await page.evaluate(() => document.documentElement.classList.contains("touch-ui"));
  for (const from of ["ahead", "behind"]) {
    await face(page, from);
    await settled(page);
    await startCompare(page);
    await dragTurn(page, vw, vh, touch);
    await sleep(600);
    const c = await stopCompare(page);
    check(`${size}: stopped and turning from ${from} → the arrow on the page follows the lock, frame by frame`,
      c.frames >= 8 && c.arrowLong === 0, `(${c.arrowBad} of ${c.frames} frames out of step, ${c.arrowRun} in a row and ${c.arrowMs} ms at most; an arrow was due on ${c.arrowFrames})`);
    check(`${size}: stopped and turning from ${from} → the marker on the page follows the lock, frame by frame`,
      c.frames >= 8 && c.markerLong === 0, `(${c.markerBad} of ${c.frames} frames out of step, ${c.markerRun} in a row and ${c.markerMs} ms at most; a marker was due on ${c.markerFrames})`);
  }

  // Flying away from the world with one control held: the distance keeps counting. The speed
  // is steady and no key changes, so nothing but the HUD's own frame loop can move the number.
  await face(page, "behind");
  await settled(page);
  const thrust = touch ? await page.evaluate(() => { const r = document.querySelector("#touch-btn-thrust").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }) : null;
  if (touch) await page.touchscreen.touchStart(thrust.x, thrust.y); else await page.keyboard.down("KeyW");
  await sleep(1500); // under way, and the redraw that the key press itself causes is over
  await startDistanceCompare(page);
  await sleep(4000);
  const d = await stopDistanceCompare(page);
  if (touch) await page.touchscreen.touchEnd(); else await page.keyboard.up("KeyW");
  const flown = Math.abs((d.to ?? 0) - (d.from ?? 0));
  check(`${size}: flying at a steady speed with THRUST held → the star moved and its speed did not change`,
    d.frames >= 8 && flown > 3 && d.speeds.length === 1, `(${flown.toFixed(1)} u over ${d.frames} frames, speed ${d.speeds.join(" / ")} u/s)`);
  for (const [k, what] of [["arrow", "the distance under the arrow"], ["chip", "the distance on the target chip"]]) {
    check(`${size}: flying at a steady speed with THRUST held → ${what} keeps counting, frame by frame`,
      d[k].seen >= 8 && d[k].run <= 2 && d[k].first !== d[k].last,
      `("${d[k].first}" → "${d[k].last}"; ${d[k].bad} of ${d[k].seen} frames out of step, ${d[k].run} in a row at most)`);
  }
  await sleep(600);

  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
