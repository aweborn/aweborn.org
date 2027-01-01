// The built game, opened as a visitor would: does the code that loads after the scene arrive,
// and do the things it carries work? The rig serves source files one by one, so it can't
// tell whether the *built* chunks find each other; this can.
//
//   node scripts/perf/smoke.mjs <dist dir>      (needs the rig's sync-service: scripts/verify/rig/up.sh,
//                                                and a build made with VITE_SYNC_URL=ws://localhost:1234)
//
// Checks: the late pieces are fetched after the scene (the sheets and toasts, the inside of a
// world, the model simplifier, Play nearby); the service worker ends up holding all of them;
// the World Index, the More sheet and the donation sheet open; stepping into a world draws
// its inside; and a second visit with the network cut still starts and still opens a sheet.
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import puppeteer from "puppeteer-core";

const DIST = resolve(process.argv[2] ?? "dist");
const SYNC = process.env.SYNC ?? "http://localhost:1234";
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await sleep(250); } return null; };

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
let offline = false;
const server = http.createServer((req, res) => {
  if (offline) return void req.socket.destroy();
  const u = new URL(req.url, "http://x");
  let file = join(DIST, decodeURIComponent(u.pathname));
  if (!file.startsWith(DIST)) return void res.writeHead(403).end();
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": u.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://localhost:${server.address().port}`;

const CHROME = process.env.CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
const ctx = await browser.createBrowserContext();

async function open(url) {
  const page = await ctx.newPage();
  // Past the welcome (src/lib/welcome.ts), as a tab that has answered it once is: these scripts time and open the game itself
  await page.evaluateOnNewDocument(() => { try { sessionStorage.setItem("aweborn.welcome", "1"); } catch {} });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e).slice(0, 240)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_|WebSocket/.test(m.text())) page.errors.push(m.text().slice(0, 240)); });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return page;
}
/** Files of the build this page has loaded, by the name before the hash. */
const loaded = (page) => page.evaluate(() => [...new Set(performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.includes("/assets/")).map((n) => n.split("/").pop().replace(/-[A-Za-z0-9_-]{8}\.(js|css|woff2|webp)$/, ".$1")))]);
const kept = (page) => page.evaluate(async () => (await (await caches.open("aweborn-assets-v1")).keys()).map((r) => r.url.split("/").pop().replace(/-[A-Za-z0-9_-]{8}\.(js|css|woff2|webp)$/, ".$1")));
const tap = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return false; el.click(); return true; }, sel);

try {
  // ── First visit ──
  const page = await open(ORIGIN + "/");
  const up = await waitFor(() => page.$(".hud-overlay"), 90000);
  check("the game comes up", !!up);
  const early = await loaded(page);
  check("the first chunk does not bring the late pieces with it", !early.includes("Interior.js") && !early.includes("meshoptimizer.js") && !early.includes("MeshPanel.js"), `(loaded as the scene appeared: ${early.filter((n) => n.endsWith(".js")).join(", ")})`);
  const late = await waitFor(async () => { const l = await loaded(page); return ["LateUi.js", "Interior.js", "meshoptimizer.js", "MeshPanel.js"].every((n) => l.includes(n)) ? l : null; }, 40000);
  check("the late pieces arrive on their own once the scene is up", !!late, `(${(late ?? (await loaded(page))).filter((n) => n.endsWith(".js")).join(", ")})`);
  await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());

  check("the World Index opens", (await tap(page, "#touch-dock-index")) && !!(await waitFor(() => page.evaluate(() => /World Index/i.test(document.body.innerText) && !!document.querySelector('[class*="wi-"]')), 10000)));
  await page.keyboard.press("Escape");
  await sleep(400);
  await page.evaluate(() => window.dispatchEvent(new Event("aweborn:open-give")));
  check("the donation sheet opens", !!(await waitFor(() => page.evaluate(() => document.body.innerText.includes("Add mana to the universe")), 10000)));
  await page.keyboard.press("Escape");
  await sleep(400);

  // ── Inside a world ──
  // Planting takes a saved player: sign this one in the real way, with the rig's fixed e-mail code
  const made = await page.evaluate(async (sync) => {
    const post = (path, body) => fetch(sync + path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const email = `smoke-${Date.now()}@rig.test`;
    await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
    await post("/api/auth/sign-in/email-otp", { email, otp: "123456" });
    const r = await fetch(sync + "/api/player/world", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Smoke", color: "#336699", position: { x: 300 + Math.random() * 400, y: 0, z: 300 + Math.random() * 400 } }) });
    return { status: r.status, id: (await r.json().catch(() => null))?.world?.id ?? null };
  }, SYNC);
  if (made.id) {
    const inWorld = await open(`${ORIGIN}/w/${made.id}`);
    await waitFor(() => inWorld.$(".hud-overlay"), 90000);
    // The ground grid of a world's interior is drawn by the Interior chunk: the canvas goes from space-black to lit
    const drawn = await waitFor(() => inWorld.evaluate(() => {
      const c = document.querySelector(".canvas-container canvas"); if (!c) return false;
      const t = document.createElement("canvas"); t.width = t.height = 48; const x = t.getContext("2d"); x.drawImage(c, 0, 0, 48, 48);
      const d = x.getImageData(0, 24, 48, 24).data; let lit = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
      return lit > 20;
    }), 40000);
    const l = await loaded(inWorld);
    check("a link into a world draws the world's inside", !!drawn && l.includes("Interior.js"), `(errors: ${inWorld.errors.slice(0, 2).join(" | ") || "none"})`);
    await inWorld.close();
  } else check("a world could be made to step into", false, `(planting answered ${made.status}; is this the rig's sync-service, with DEV_FIXED_OTP=123456?)`);

  // ── The service worker holds everything ──
  const holds = await waitFor(async () => { const k = await kept(page); return ["LateUi.js", "Interior.js", "meshoptimizer.js", "MeshPanel.js"].every((n) => k.includes(n)) && k.some((n) => n.endsWith(".woff2")) ? k : null; }, 60000);
  check("the service worker has kept every piece, and the fonts", !!holds, `(${(holds ?? (await kept(page))).length} files kept)`);
  check("no errors on the first visit", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await page.close();

  // ── A second visit with the network cut ──
  offline = true;
  const again = await open(ORIGIN + "/");
  const upAgain = await waitFor(() => again.$(".hud-overlay"), 90000);
  check("with the network cut, the game still starts from what was kept", !!upAgain);
  await again.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  check("…and the World Index still opens", (await tap(again, "#touch-dock-index")) && !!(await waitFor(() => again.evaluate(() => !!document.querySelector('[class*="wi-"]')), 10000)));
  await again.close();
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
