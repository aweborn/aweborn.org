// First load in a lab: how long a built copy of the game takes to come up on a given
// connection, and what it downloads on the way (docs/research/2026-12-first-load).
//
//   node scripts/perf/first-load.mjs <dist dir> [label] [--runs 2] [--profiles weak,3g,4g] [--path /]
//
// The build must point at a running sync-service on localhost:
//   scripts/verify/rig/up.sh
//   VITE_SYNC_URL=ws://localhost:1234 VITE_STRIPE_PUBLISHABLE_KEY=pk_test_lab npx vite build --outDir /tmp/dist-now
//   node scripts/perf/first-load.mjs /tmp/dist-now now
//
// What it does: serves the build the way the CDN does (brotli, long cache on hashed files),
// opens it in a fresh headless Chrome profile for every run (nothing cached, no service
// worker yet), with the connection held to a profile by Chrome's own network emulation.
// Fonts, Stripe and the cloud texture come from other hosts on the live site; the sandbox
// can't reach them, so they are answered here with stand-ins of the same size, sent through
// the same throttled connection.
//
// What it is not: a phone. Chrome renders in software here, so everything after "code in" is
// slower than on a real device, by the same amount for every build. Compare builds with each
// other, not these seconds with a phone's.
//
// The columns: "first paint" = something on screen that isn't background (the boot splash,
// or before it existed, React's first render); "game starts" = React has drawn, which takes
// all the code the page asks for up front; "space drawn" = the 3D canvas shows something;
// "loading screen gone" = the HUD is up (before 2026-12-23 that could be seconds before space
// was drawn). The kilobytes are split at "game starts": what a player waited for, and what
// came in behind the scene.
import http from "node:http";
import zlib from "node:zlib";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const RUNS = Number(opt("runs", 2));
const PATH = opt("path", "/");
const WANT = opt("profiles", "weak,3g,4g").split(",");
const DIST = resolve(args[0] ?? "dist");
const LABEL = args[1] ?? DIST;
if (!existsSync(join(DIST, "index.html"))) { console.error(`no index.html in ${DIST}`); process.exit(2); }

// Connections. down/up in kbit/s, latency in ms added to every request.
const PROFILES = {
  weak: { name: "weak signal (400 kbit/s, 400 ms)", down: 400, up: 150, latency: 400 },
  "3g": { name: "slow mobile (1.6 Mbit/s, 150 ms)", down: 1600, up: 750, latency: 150 },
  "4g": { name: "good mobile (9 Mbit/s, 60 ms)", down: 9000, up: 4000, latency: 60 },
};

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm" };
const COMPRESS = new Set([".html", ".js", ".css", ".svg", ".json", ".webmanifest"]);
const brCache = new Map();
const br = (path, buf) => { let b = brCache.get(path); if (!b) brCache.set(path, (b = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }))); return b; };

// Stand-ins for what the live site takes from other hosts, at the sizes measured there
// (2026-12-23): Google's stylesheet 1 KB and two fonts 48 + 32 KB, Stripe's script 319 KB.
const FONT_CSS = `@font-face{font-family:'Inter';font-weight:300 800;font-display:swap;src:url(https://fonts.gstatic.com/s/inter/lab.woff2) format('woff2')}\n@font-face{font-family:'Outfit';font-weight:300 800;font-display:swap;src:url(https://fonts.gstatic.com/s/outfit/lab.woff2) format('woff2')}\n`;
const EXT = {
  "/__ext/fonts.css": { type: "text/css", body: Buffer.from(FONT_CSS + "/*" + "x".repeat(600) + "*/") },
  "/__ext/inter.woff2": { type: "font/woff2", body: randomBytes(48260) },
  "/__ext/outfit.woff2": { type: "font/woff2", body: randomBytes(32228) },
  // Incompressible padding inside a comment, so it travels at Stripe's real size
  "/__ext/stripe.js": { type: "text/javascript", body: Buffer.from(`window.Stripe=function(k){return{__standIn:true,key:k}};window.Stripe.version=3;/*${randomBytes(239000).toString("base64")}*/`) },
  // Until 2026-12-23 the nebula's sprite came from rawcdn.githack.com: 92 KB the scene waited for
  "/__ext/cloud.png": { type: "image/png", body: paddedPng(92279) },
};
/** A valid 1×1 PNG that is `size` bytes long (the padding rides in a text chunk decoders skip). */
function paddedPng(size) {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const iend = png.subarray(png.length - 12);
  const data = Buffer.concat([Buffer.from("tEXt"), Buffer.from("pad\0"), randomBytes(Math.max(0, size - png.length - 12 - 4)).map((b) => 32 + (b % 90))]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length - 4);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(data) >>> 0);
  return Buffer.concat([png.subarray(0, png.length - 12), len, data, crc, iend]);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  res.setHeader("Access-Control-Allow-Origin", "*");
  const ext = EXT[u.pathname];
  if (ext) return void res.writeHead(200, { "Content-Type": ext.type, "Content-Length": ext.body.length, "Cache-Control": "public, max-age=86400" }).end(ext.body);
  let file = join(DIST, decodeURIComponent(u.pathname));
  if (!file.startsWith(DIST)) return void res.writeHead(403).end();
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html"); // /w/<id> and friends are the app
  const e = extname(file);
  let body = readFileSync(file);
  const head = { "Content-Type": TYPES[e] ?? "application/octet-stream", "Cache-Control": u.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" };
  if (COMPRESS.has(e) && /\bbr\b/.test(req.headers["accept-encoding"] ?? "")) { body = br(file, body); head["Content-Encoding"] = "br"; }
  head["Content-Length"] = body.length;
  res.writeHead(200, head).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const ORIGIN = `http://localhost:${PORT}`;

const CHROME = process.env.CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });

const kind = (url) => {
  if (url.includes("/__ext/stripe") || url.includes("stripe.com")) return "stripe";
  if (url.includes("/__ext/") || url.includes("fonts.g")) return /cloud/.test(url) ? "other" : "fonts";
  if (/\.woff2(\?|$)/.test(url)) return "fonts";
  if (/\/assets\/[^/]+\.js(\?|$)/.test(url) && url.startsWith(ORIGIN)) return "code";
  if (/\/assets\/[^/]+\.css(\?|$)/.test(url) && url.startsWith(ORIGIN)) return "code";
  if (/\/assets\/[a-f0-9]{64}\.(glb|mp3|wav|webp)(\?|$)/.test(url)) return "world files";
  return "other";
};

async function once(profile) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  // Past the welcome (src/lib/welcome.ts), as a tab that has answered it once is: these scripts time and open the game itself
  await page.evaluateOnNewDocument(() => { try { sessionStorage.setItem("aweborn.welcome", "1"); } catch {} });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const cond = { offline: false, latency: profile.latency, downloadThroughput: (profile.down * 1000) / 8, uploadThroughput: (profile.up * 1000) / 8 };
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", cond);
  // Bytes on the wire per request, from Chrome itself. Once the service worker is in charge
  // it does the fetching (what loads after the scene), so its requests are counted too; the
  // page's own record of those shows no bytes, so nothing is counted twice.
  const wire = new Map();
  const count = (session, tag) => {
    const urls = new Map();
    session.on("Network.requestWillBeSent", (e) => urls.set(e.requestId, { url: e.request.url, start: e.timestamp, wall: e.wallTime * 1000 }));
    session.on("Network.loadingFinished", (e) => { const r = urls.get(e.requestId); if (r) wire.set(tag + e.requestId, { ...r, bytes: e.encodedDataLength, end: e.timestamp }); });
  };
  count(cdp, "page:");
  // A service worker is its own target: hold it to the same connection
  let workers = 0;
  const onTarget = async (t) => {
    if (t.type() !== "service_worker" || t.browserContext() !== ctx) return;
    try { const s = await t.createCDPSession(); count(s, `sw${++workers}:`); await s.send("Network.enable"); await s.send("Network.emulateNetworkConditions", cond); } catch { /* gone already */ }
  };
  browser.on("targetcreated", onTarget);
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = req.url();
    const to = u.startsWith("https://fonts.googleapis.com/") ? "fonts.css" : u.includes("fonts.gstatic.com") ? (u.includes("outfit") ? "outfit.woff2" : "inter.woff2") : /js\.stripe\.com\/.*stripe\.js|js\.stripe\.com\/v3\/?$/.test(u) ? "stripe.js" : u.includes("githack.com") ? "cloud.png" : null;
    if (to) return req.continue({ url: `${ORIGIN}/__ext/${to}` });
    if (/stripe\.(com|network)/.test(u)) return req.abort();
    req.continue();
  });
  await page.evaluateOnNewDocument(() => {
    window.__t = { paint: null, app: null, scene: null, space: null };
    // "Space is drawn": the canvas shows something other than black. The loading screen goes
    // when the canvas exists, which can be before anything is in it.
    const probe = document.createElement("canvas"); probe.width = probe.height = 64;
    const px = probe.getContext("2d", { willReadFrequently: true });
    const look = () => {
      if (window.__t.space !== null) return;
      const c = document.querySelector(".canvas-container canvas");
      if (c && c.width) {
        try {
          px.drawImage(c, 0, 0, 64, 64);
          const d = px.getImageData(0, 0, 64, 64).data;
          let lit = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) lit++;
          if (lit >= 3) window.__t.space = performance.now();
        } catch { /* not drawable yet */ }
      }
      setTimeout(look, 100);
    };
    setTimeout(look, 100);
    // The first thing drawn that isn't background: the boot splash, or before it existed, React's first render
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.name === "first-contentful-paint") window.__t.paint = e.startTime; }).observe({ type: "paint", buffered: true });
    new MutationObserver(() => {
      if (window.__t.app === null && document.querySelector("#root > :not(.boot)")) window.__t.app = performance.now();
      if (window.__t.scene === null && document.querySelector(".hud-overlay")) window.__t.scene = performance.now();
    }).observe(document, { childList: true, subtree: true });
  });
  const t0 = Date.now();
  await page.goto(ORIGIN + PATH, { waitUntil: "domcontentloaded", timeout: 240000 }).catch(() => {});
  const deadline = Date.now() + 240000;
  let t = { paint: null, app: null, scene: null, space: null };
  while (Date.now() < deadline) {
    t = await page.evaluate(() => window.__t).catch(() => t);
    if (t.scene !== null && t.space !== null) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  // Let what was still arriving finish, and what loads after the scene load too (the rest of
  // the game's code, Stripe at Origin)
  await new Promise((r) => setTimeout(r, Math.min(25000, 6000 + 1200000 / profile.down)));
  // Sorted by when each request was sent: before the game started (React's first render,
  // which needs every piece of code the page asks for up front), or after
  // (the page's clock and Chrome's are lined up through wall-clock time)
  const origin = await page.evaluate(() => performance.timeOrigin).catch(() => 0);
  const startAt = t.app === null ? Infinity : origin + t.app - 5;
  const by = {};
  const after = {};
  for (const r of wire.values()) {
    const k = kind(r.url);
    if (r.wall <= startAt) by[k] = (by[k] ?? 0) + r.bytes;
    else after[k] = (after[k] ?? 0) + r.bytes;
  }
  browser.off("targetcreated", onTarget);
  await ctx.close();
  return { paint: t.paint, app: t.app, scene: t.scene, space: t.space, by, after, wall: Date.now() - t0 };
}

const kb = (n) => (n ? Math.round(n / 1024) : 0);
const s1 = (ms) => (ms === null || !isFinite(ms) ? "  —  " : (ms / 1000).toFixed(1).padStart(5));
const median = (xs) => { const a = xs.filter((x) => x !== null && isFinite(x)).sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };

console.log(`\n${LABEL}  (${DIST}, path ${PATH}, ${RUNS} run${RUNS > 1 ? "s" : ""} each, median shown)`);
const col = (n, w) => String(kb(n)).padStart(w);
console.log("connection                           | first paint | game starts | space drawn | loading screen gone || KB before the game starts: code  fonts  other || KB after: code  fonts  stripe  world  other");
const out = [];
for (const key of WANT) {
  const p = PROFILES[key];
  if (!p) continue;
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await once(p));
  const m = (f) => median(runs.map(f));
  const row = {
    profile: key, paint: m((r) => r.paint), app: m((r) => r.app), space: m((r) => r.space), scene: m((r) => r.scene),
    code: m((r) => r.by.code ?? 0), fonts: m((r) => r.by.fonts ?? 0), other: m((r) => (r.by.other ?? 0) + (r.by.stripe ?? 0) + (r.by["world files"] ?? 0)),
    afterCode: m((r) => r.after.code ?? 0), afterFonts: m((r) => r.after.fonts ?? 0), afterStripe: m((r) => r.after.stripe ?? 0), afterWorld: m((r) => r.after["world files"] ?? 0), afterOther: m((r) => r.after.other ?? 0),
  };
  out.push(row);
  console.log(`${p.name.padEnd(36)} | ${s1(row.paint)} s     | ${s1(row.app)} s     | ${s1(row.space)} s     | ${s1(row.scene)} s             || ${col(row.code, 31)} ${col(row.fonts, 6)} ${col(row.other, 6)} || ${col(row.afterCode, 14)} ${col(row.afterFonts, 6)} ${col(row.afterStripe, 7)} ${col(row.afterWorld, 6)} ${col(row.afterOther, 6)}`);
}
if (process.env.JSON_OUT) (await import("node:fs")).writeFileSync(process.env.JSON_OUT, JSON.stringify({ label: LABEL, path: PATH, rows: out }, null, 1));
await browser.close();
server.close();
