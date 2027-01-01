// How the game starts on a device with no graphics chip (docs/research/2027-01-load-speed).
//   node scripts/perf/software-gpu.mjs <dist> <phone|desktop> [cpu divisor]
// Serves a build on localhost (game server: the rig's), opens it fresh in headless Chrome, times the start.
import http from "node:http"; import puppeteer from "puppeteer-core"; import { readFileSync, existsSync, statSync } from "node:fs"; import { join, extname } from "node:path";
const DIST = process.argv[2]; const profile = process.argv[3] ?? "phone"; const cpu = Number(process.argv[4] ?? (profile === "phone" ? 4 : 1));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2", ".webp": "image/webp" };
const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split("?")[0]); let f = join(DIST, p); if (p === "/sw.js") { s.writeHead(404); return s.end(); } if (!existsSync(f) || statSync(f).isDirectory()) { if (extname(p)) { s.writeHead(404); return s.end(); } f = join(DIST, "index.html"); } s.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" }); s.end(readFileSync(f)); });
await new Promise((r) => srv.listen(0, r)); const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
const page = await browser.newPage(); const phone = profile === "phone";
await page.setViewport(phone ? { width: 412, height: 823, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
const cdp = await page.createCDPSession(); if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
// PLAY=1: past the welcome (src/lib/welcome.ts), to time the game itself. Without it the home page rests on the welcome and "play" stays null.
if (process.env.PLAY) await page.evaluateOnNewDocument(() => { try { sessionStorage.setItem("aweborn.welcome", "1"); } catch {} });
page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 200)));
await page.evaluateOnNewDocument(() => { window.__lt = []; window.__frames = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true });
  const tick = () => { window.__frames.push(Math.round(performance.now())); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  setInterval(() => { const now = Math.round(performance.now()); if (!window.__app && document.querySelector(".loading-screen")) window.__app = now; if (window.__app && !window.__play && !document.querySelector(".loading-screen") && !document.querySelector(".boot")) window.__play = now; }, 50); });
const WINDOW = Number(process.env.WINDOW ?? 20000);
if (process.env.TRACE) await page.tracing.start({ path: "/tmp/software-gpu-trace.json", categories: ["devtools.timeline", "v8", "gpu", "disabled-by-default-devtools.timeline"] });
await page.goto(`http://localhost:${port}${process.env.PATHNAME ?? "/"}`, { waitUntil: "domcontentloaded" });
await new Promise((s) => setTimeout(s, WINDOW));
const r = await page.evaluate((W) => { const lt = window.__lt.filter(([s]) => s < W); const after = window.__frames.filter((t) => t > (window.__play ?? 0) && t < W);
  const c = document.querySelector("canvas"); return { app: window.__app, play: window.__play ?? null, tbtToPlay: lt.filter(([s]) => s < (window.__play ?? W)).reduce((a, [, d]) => a + Math.max(0, d - 50), 0), tbtWindow: lt.reduce((a, [, d]) => a + Math.max(0, d - 50), 0), longest: Math.max(0, ...lt.map((x) => x[1])), fpsAfterPlay: window.__play ? +(after.length / ((W - window.__play) / 1000)).toFixed(1) : null, canvas: c ? [c.width, c.height] : null }; }, WINDOW);
console.log(JSON.stringify({ profile, cpu, ...r }));
if (process.env.TRACE) { await page.tracing.stop(); const ev = JSON.parse(readFileSync("/tmp/software-gpu-trace.json", "utf8")).traceEvents;
  const main = ev.find((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain" && ev.some((x) => x.pid === e.pid && x.name === "EvaluateScript"));
  const X = ev.filter((e) => e.ph === "X" && e.pid === main.pid && e.tid === main.tid && e.dur).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const nav = ev.find((e) => e.name === "navigationStart" || (e.name === "ResourceSendRequest"))?.ts ?? X[0].ts;
  const self = new Map(); const st = [];
  for (const e of X) { while (st.length && st[st.length - 1].end <= e.ts) st.pop(); if (st.length) st[st.length - 1].child += e.dur; const n = { end: e.ts + e.dur, child: 0 }; st.push(n); e.__n = n; }
  for (const e of X) { if ((e.ts - nav) / 1000 > (r.play ?? 1e9)) continue; self.set(e.name, (self.get(e.name) ?? 0) + (e.dur - e.__n.child) / 1000); }
  console.log("self time until playable:\n" + [...self].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${String(Math.round(v)).padStart(6)} ms  ${k}`).join("\n"));
  console.log("tasks > 150 ms:"); for (const e of X) if (e.dur > 150000 && e.name === "RunTask") { const kids = X.filter((k) => k !== e && k.ts >= e.ts && k.ts + k.dur <= e.ts + e.dur && k.dur > 40000).sort((a, b) => b.dur - a.dur).slice(0, 7).map((k) => `${k.name}${k.args?.data?.functionName ? ":" + k.args.data.functionName : ""}${k.args?.data?.url ? "(" + k.args.data.url.split("/").pop().slice(0, 24) + ")" : ""} ${Math.round(k.dur / 1000)}`); console.log(Math.round((e.ts - nav) / 1000), Math.round(e.dur / 1000), kids.join(" | ")); } }
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await browser.close(); srv.close();
