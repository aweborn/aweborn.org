// Frame-by-frame recorder for a machine that draws the 3D scene slowly (no graphics card).
// The page's own clock (performance.now, Date.now, timers, requestAnimationFrame, CSS
// animations) is taken over: it stands still until step(ms) moves it on by one frame's
// worth, the game draws that frame, and a screenshot is saved. Played back at FPS the
// frames show the game at its real speed, however long each took to draw.
import { writeFileSync, mkdirSync } from "node:fs";

/** Runs in the page before any of its code (evaluateOnNewDocument). */
export function installWarp() {
  const R = {
    now: performance.now.bind(performance), dnow: Date.now.bind(Date),
    raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window),
    st: window.setTimeout.bind(window), ct: window.clearTimeout.bind(window),
    si: window.setInterval.bind(window), ci: window.clearInterval.bind(window),
  };
  let frozen = false, vt = 0, dateOff = 0;
  const timers = new Map(), rafs = new Map(), seen = new WeakSet();
  let nextId = 1_000_000;
  performance.now = () => (frozen ? vt : R.now());
  Date.now = () => (frozen ? Math.round(vt + dateOff) : R.dnow());
  window.setTimeout = (fn, ms = 0, ...args) => {
    if (typeof fn !== "function") return R.st(fn, ms);
    const id = nextId++;
    const t = { fn, args, due: performance.now() + (Number(ms) || 0), every: null, real: null };
    if (!frozen) t.real = R.st(() => { timers.delete(id); fn(...args); }, ms);
    timers.set(id, t);
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    if (typeof fn !== "function") return R.si(fn, ms);
    const id = nextId++;
    const every = Math.max(1, Number(ms) || 0);
    const t = { fn, args, due: performance.now() + every, every, real: null };
    if (!frozen) t.real = R.si(() => { t.due = R.now() + every; fn(...args); }, ms);
    timers.set(id, t);
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => {
    const t = timers.get(id);
    if (!t) { R.ct(id); return; }
    if (t.real !== null) { R.ct(t.real); R.ci(t.real); }
    timers.delete(id);
  };
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    const r = { cb, real: null };
    if (!frozen) r.real = R.raf((ts) => { rafs.delete(id); cb(ts); });
    rafs.set(id, r);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const r = rafs.get(id);
    if (!r) { R.caf(id); return; }
    if (r.real !== null) R.caf(r.real);
    rafs.delete(id);
  };
  const holdAnimations = (dt) => {
    for (const a of document.getAnimations()) {
      try {
        if (!seen.has(a)) { seen.add(a); a.pause(); if (!dt) continue; }
        if (!dt) continue;
        const end = a.effect?.getComputedTiming().endTime ?? Infinity;
        const next = (Number(a.currentTime) || 0) + dt;
        if (next >= end) a.finish(); else a.currentTime = next;
      } catch { /* an animation that went away */ }
    }
  };
  const realTask = () => new Promise((res) => R.st(res, 0));
  window.__warp = {
    frozen: () => frozen,
    freeze() {
      if (frozen) return;
      vt = R.now(); dateOff = R.dnow() - vt; frozen = true;
      for (const t of timers.values()) if (t.real !== null) { R.ct(t.real); R.ci(t.real); t.real = null; }
      for (const r of rafs.values()) if (r.real !== null) { R.caf(r.real); r.real = null; }
      holdAnimations(0);
    },
    /** Move the clock on by dt ms: due timers, then one animation frame, then CSS animations. */
    async step(dt) {
      const target = vt + dt;
      for (let guard = 0; guard < 5000; guard++) {
        let pick = null, pickId = null;
        for (const [id, t] of timers) if (t.due <= target && (!pick || t.due < pick.due)) { pick = t; pickId = id; }
        if (!pick) break;
        vt = Math.max(vt, pick.due);
        if (pick.every) pick.due += pick.every; else timers.delete(pickId);
        try { pick.fn(...pick.args); } catch (e) { console.error(e); }
      }
      vt = target;
      holdAnimations(dt);
      const cbs = [...rafs.values()];
      rafs.clear();
      for (const r of cbs) { try { r.cb(vt); } catch (e) { console.error(e); } }
      await realTask(); await realTask();
      holdAnimations(0);
    },
  };
}

/** A recorder on a page that has installWarp() in it. */
export async function recorder(page, dir, fps = 30) {
  mkdirSync(dir, { recursive: true });
  const cdp = await page.createCDPSession();
  let n = 0;
  const t0 = Date.now();
  const rec = {
    fps,
    get frames() { return n; },
    freeze: () => page.evaluate(() => window.__warp.freeze()),
    /** Draw and save `count` frames. `each(i)` may act before each one. */
    async frames_(count, each) {
      for (let i = 0; i < count; i++) {
        if (each) await each(i, count);
        await page.evaluate((dt) => window.__warp.step(dt), 1000 / fps);
        // From a second DevTools session, which does not touch the page's emulation (see launch.mjs).
        // The picture comes at the window's real device scale factor.
        const shot = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 93 });
        writeFileSync(`${dir}/f${String(n++).padStart(5, "0")}.jpg`, Buffer.from(shot.data, "base64"));
        if (n % 30 === 0) console.log(`  frame ${n} (${(n / fps).toFixed(1)} s of video, ${Math.round((Date.now() - t0) / 1000)} s of work)`);
      }
    },
    /** `seconds` of video. */
    seconds: (s, each) => rec.frames_(Math.round(s * fps), each),
    /** Move the clock on without saving pictures (loading, waits that would be dull). */
    async skip(seconds) {
      for (let i = 0; i < Math.round(seconds * fps); i++) await page.evaluate((dt) => window.__warp.step(dt), 1000 / fps);
    },
  };
  return rec;
}
