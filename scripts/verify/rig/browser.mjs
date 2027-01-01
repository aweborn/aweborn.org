// Sandbox rig: a headless Chrome (software WebGL) for scripts that look at the app.
import puppeteer from "puppeteer-core";
import { existsSync } from "node:fs";

const CHROME = process.env.CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const VIEWPORTS = { phone: [390, 844, true], small: [360, 740, true], landscape: [844, 390, true], desktop: [1440, 900, false] };

export async function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  });
}

/** A page at one of VIEWPORTS (or [w, h, touch]); page.errors collects page errors and console errors. */
export async function open(browser, url = WEB, viewport = "phone", context = null, { firstTimer = false, flyLeft = false } = {}) {
  const [width, height, touch] = Array.isArray(viewport) ? viewport : VIEWPORTS[viewport];
  const page = await (context ?? browser).newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  await stubCdn(page);
  // The welcome (src/lib/welcome.ts) waits for a first touch or key on a first visit and on this rig's
  // software drawing. A walkthrough is past it, as a tab that has answered it once is; WELCOME=1 keeps it.
  if (!process.env.WELCOME) await page.evaluateOnNewDocument(() => { try { sessionStorage.setItem("aweborn.welcome", "1"); } catch {} });
  // SLOW=<n> divides the page's CPU by n: how a walkthrough is checked against a machine that draws a frame or two a second
  if (Number(process.env.SLOW) > 1) await (await page.createCDPSession()).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
  if (!firstTimer || flyLeft) await playedBeforeBoot(page, flyLeft);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return page;
}

/**
 * Since Phase 11's tutorial a player who has not done the required set lands in Firstlight,
 * whatever link they opened, and that is decided while the app starts. So a rig player has
 * "played before" already when the app loads: from a plain page of the site (no app on it),
 * the browser gets its guest session and makes the app's own "I've played before" call, which
 * opens every tool (the four making tools count as shown).
 * A script about the tutorial or the ladder passes `{ firstTimer: true }` and skips this.
 * `{ flyLeft: true }` is the player who used to be "new, in space, with the controls guide up":
 * the tutorial's steps on the ground are behind them (reported the way the app reports a skill),
 * flying is left, so the app starts them at the portal with the tutorial's card on screen.
 */
async function playedBeforeBoot(page, flyLeft = false) {
  await page.goto(`${WEB}privacy.html`, { waitUntil: "domcontentloaded" });
  const ok = await page.evaluate(async (auth, flyLeft) => {
    const call = (path, init) => fetch(`${auth}${path}`, { credentials: "include", ...init }).then((r) => (r.ok ? r.json().catch(() => ({})) : null)).catch(() => null);
    const json = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
    for (let i = 0; i < 20; i++) {
      const have = await call("/api/auth/get-session");
      if (!have?.user && !(await call("/api/auth/sign-in/anonymous", json))) { await new Promise((r) => setTimeout(r, 500)); continue; }
      const done = flyLeft
        ? call("/api/player/progress/report", { ...json, body: JSON.stringify({ skills: ["walk", "sprint", "jump", "place", "leave"] }) })
        : call("/api/player/progress/played-before", { method: "POST" });
      if (await done) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }, SYNC, flyLeft);
  if (!ok) console.log("note: this rig player could not be marked as having played before; the app will land it in Firstlight");
}

/**
 * The space scene's clouds load one texture from a CDN (drei's cloud.png). The sandbox has
 * no network, the load fails after a while, and the failure takes the whole canvas down
 * (the error boundary rebuilds it, which puts a player inside a world back at its entrance
 * in the middle of a script). Answer that one address with a 1×1 picture instead. Its own
 * CDP session, so scripts that intercept requests themselves are not disturbed.
 */
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
async function stubCdn(page) {
  const cdp = await page.createCDPSession();
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*githack.com*" }] });
  cdp.on("Fetch.requestPaused", (e) => {
    cdp.send("Fetch.fulfillRequest", {
      requestId: e.requestId, responseCode: 200, body: PNG_1X1,
      responseHeaders: [{ name: "Content-Type", value: "image/png" }, { name: "Access-Control-Allow-Origin", value: "*" }],
    }).catch(() => {});
  });
}

const N = Number(process.env.RIG_N ?? 0);
/** This rig copy's addresses (RIG_N picks the copy; see up.sh). */
export const WEB = `http://localhost:${5173 + 10 * N}/`;
export const SYNC = `http://localhost:${1234 + 10 * N}`;
export const RIG_DIR = `/tmp/rig${N}`;
const DB = `${RIG_DIR}/universe.db`;

/** Call the sync-service from the page (with its session cookie). */
export const api = (page, path, body) =>
  page.evaluate(async (url, body) => {
    const res = await fetch(url, { method: body === undefined ? "GET" : "POST", credentials: "include", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: res.status, data: await res.json().catch(() => null) };
  }, SYNC + path, body);

/** Run `fn(store state getter)` against one of the app's zustand stores, e.g. store(page, "universeStore", "useUniverseStore", (s) => s.activeWorldId). */
export const store = (page, file, hook, fn, ...args) =>
  page.evaluate(async (file, hook, fn, args) => {
    const mod = await import(`/src/${file}.ts`);
    return new Function("s", "args", `return (${fn})(s, ...args)`)(mod[hook].getState(), args);
  }, file, hook, fn.toString(), args);

/** Poll `fn` (may be async) until it returns something truthy; null after `ms`. */
export async function waitFor(fn, ms = 30000, every = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    await sleep(every);
  }
  return null;
}

/**
 * Wait until the page's app has its session (an anonymous player is made on first load);
 * returns the playerId.
 *
 * The app gives its sign-in 5 s and then lets the visitor play as a guest for that load
 * (src/lib/player.ts: play is never blocked). A machine that draws slowly, or a script that
 * opens several pages at once, runs past those 5 s; the sign-in itself still completes on the
 * server, so the next load has its player. So a page that came up as a guest is loaded again
 * (up to `loads` times) instead of failing the script. Before 2026-12-28 this threw, and
 * check-delete-player.mjs could not run on the operations server.
 *
 * Since Phase 11 a new player starts with every tool locked. The rig's players have "played
 * before" (the app's own skip, the same call its button makes), so scripts about other things
 * find the tools open. A script about the ladder itself passes `{ firstTimer: true }`.
 */
export async function session(page, ms = 40000, loads = 5, { firstTimer = false, flyLeft = false } = {}) {
  const snapshot = () => page.evaluate(async () => {
    const p = (await import("/src/lib/player.ts")).getPlayerSnapshot();
    return p ? { id: p.playerId, guest: p.isGuest } : null;
  });
  for (let load = 1; load <= loads; load++) {
    const p = await waitFor(snapshot, ms);
    if (p && !p.guest) {
      if (!firstTimer && !flyLeft) await playedBefore(page);
      return p.id;
    }
    if (!p) break; // the app never started: loading again would hide that
    if (load < loads) {
      console.log(`sign-in ran past the app's 5 s on this machine; loading the page again (${load})`);
      await page.reload({ waitUntil: "domcontentloaded" });
    }
  }
  throw new Error(`no session after ${loads} loads`);
}

/** The app's "I've played before": the required set counts as learned and the tools open. */
export const playedBefore = (page) =>
  page.evaluate(async () => {
    const m = await import("/src/stores/progressStore.ts");
    for (let i = 0; i < 20 && !(await m.playedBefore()); i++) await new Promise((r) => setTimeout(r, 500));
  });

let emailN = 0;
/**
 * Make this page's guest a saved player and return its playerId. Every rig script gets
 * its saved players this way: the real sign-in (an e-mail code; the rig's server runs
 * with DEV_FIXED_OTP=123456), so no script opens the server's database. If that fails,
 * falls back to flipping `isAnonymous` in the rig's database.
 */
export async function savedPlayer(page) {
  await session(page);
  const email = `rig-${Date.now()}-${++emailN}@rig.test`;
  const r = await page.evaluate(async (email) => {
    const m = await import("/src/lib/player.ts");
    const sent = await m.sendEmailCode(email);
    return sent.ok ? m.verifyEmailCode(email, "123456") : sent;
  }, email);
  if (!r.ok) {
    console.log("e-mail sign-in failed, flipping the database row instead:", r.message);
    const me = (await api(page, "/api/player/me")).data;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(DB);
    db.prepare(`UPDATE "user" SET isAnonymous = 0 WHERE playerId = ?`).run(me.playerId);
    db.close();
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  const saved = await waitFor(() => page.evaluate(async () => {
    const p = (await import("/src/lib/player.ts")).getPlayerSnapshot();
    return p && !p.isGuest && !p.isAnonymous ? p.playerId : null;
  }), 40000);
  if (!saved) throw new Error("the player is not saved after signing in");
  await sleep(1500);
  return saved;
}

/** Plant a world as this page's player; returns its id. */
export async function plantWorld(page, name = "Rig World", at = { x: 300, y: 0, z: 300 }) {
  const r = await api(page, "/api/player/world", { name, color: "#336699", position: at });
  if (r.status !== 200) throw new Error(`plant failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data.world.id;
}

/** Step into a world and wait until it has loaded (then `settle` ms for the scene). */
export async function enterWorld(page, worldId, settle = 2500) {
  await page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().enterWorld(id), worldId);
  const ok = await waitFor(() => page.evaluate(async (id) => {
    const u = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState();
    const w = (await import("/src/stores/worldStore.ts")).useWorldStore.getState();
    return u.activeWorldId === id && w.loaded === true;
  }, worldId), 40000);
  if (!ok) throw new Error(`world ${worldId} did not load`);
  await sleep(Math.min(settle, 2500));
}

/** Where the player stands inside a world / put them somewhere. */
export const standAt = (page, x, y, z) =>
  page.evaluate(async (x, y, z) => {
    const { interiorController: c } = await import("/src/systems/InteriorController.ts");
    c.state = { ...c.state, x, y, z, vx: 0, vy: 0, vz: 0 };
    c.prev = c.state;
  }, x, y, z);

/**
 * Walk the player to a point at `speed` m/s in real time (a straight line, in small steps).
 * Inside a match the server checks positions (shared/match-sanity.ts), so a `standAt` jump
 * across the arena is refused there, as a teleport hack would be: scripts walk instead.
 * Resolves when the player is there.
 */
export const walkTo = (page, x, y, z, speed = 6) =>
  page.evaluate(async (x, y, z, speed) => {
    const { interiorController: c } = await import("/src/systems/InteriorController.ts");
    let last = performance.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 50));
      const now = performance.now();
      // A stalled page (software rendering) catches up at the same speed, never more than half a second's worth at once
      const reach = speed * Math.min(0.5, (now - last) / 1000);
      last = now;
      const dx = x - c.state.x, dy = y - c.state.y, dz = z - c.state.z;
      const d = Math.hypot(dx, dy, dz);
      const k = d <= reach ? 1 : reach / d;
      c.state = { ...c.state, x: c.state.x + dx * k, y: c.state.y + dy * k, z: c.state.z + dz * k, vx: 0, vy: 0, vz: 0 };
      c.prev = c.state;
      if (k === 1) return;
    }
  }, x, y, z, speed);
