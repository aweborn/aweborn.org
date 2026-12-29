// The address for the last seconds of the video: "aweborn.org" in the game's own display font,
// as a see-through picture the size of a frame. ffmpeg fades it in over the cosmos.
//   RIG_N=7 node scripts/video/endcard.mjs <out.png> [device scale factor: the same as the frames]
import { launch, WEB } from "../verify/rig/browser.mjs";
const out = process.argv[2];
const dsf = Number(process.argv[3] ?? 1080 / 390);
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: dsf });
// As a data URL: a page made with setContent may not load a font from another origin
const font = "data:font/woff2;base64," + Buffer.from(await (await fetch(`${WEB}node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2`)).arrayBuffer()).toString("base64");
await page.setContent(`<!doctype html><style>
  @font-face { font-family: Outfit; src: url('${font}') format('woff2-variations'); font-weight: 100 900; }
  html, body { margin: 0; height: 100%; background: transparent; }
  body { display: flex; align-items: center; justify-content: center; }
  .a { font: 600 44px Outfit, sans-serif; letter-spacing: 0.01em; color: #fff; margin-top: -208px;
       text-shadow: 0 0 24px rgba(120, 190, 255, 0.55), 0 2px 10px rgba(0, 0, 0, 0.9); }
</style><div class="a">aweborn.org</div>`, { waitUntil: "load", timeout: 0 });
await page.evaluate(() => document.fonts.ready);
console.log("fonts loaded:", await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family).join(", ")));
await page.screenshot({ path: out, omitBackground: true });
await browser.close();
console.log(out);
