// Stripe's script stays off first load (2026-12-23; Alex: "I definitely want it separated
// from the initial load. Can it load when the player sights the origin?").
//   1. a player who starts at Origin: no Stripe script while the game loads; it is asked for
//      once the loading screen is gone
//   2. a player who arrives somewhere else (a link to a world far from Origin): not asked for
//   3. …until the donation sheet needs it
// The sandbox can't reach js.stripe.com, so the script is answered here with a stand-in that
// defines window.Stripe. Whether the real card form appears is a check for the live site.
// Start the rig with a key, or nothing loads at all:
//   VITE_STRIPE_PUBLISHABLE_KEY=pk_test_rig scripts/verify/rig/up.sh
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, WEB } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

/** A page that notes when the HUD first shows (the loading screen is gone) and when a Stripe script tag is added. */
async function watched(browser, url, context = null) {
  const page = await (context ?? browser).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.asked = [];
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) page.errors.push(m.text()); });
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = req.url();
    if (u.includes("githack.com")) return req.respond({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
    if (!u.includes("stripe.com") && !u.includes("stripe.network")) return req.continue();
    page.asked.push(u);
    if (/js\.stripe\.com\/.*stripe\.js/.test(u) || /js\.stripe\.com\/v3\/?$/.test(u)) return req.respond({ status: 200, contentType: "text/javascript", body: "window.Stripe = function (key) { return { __standIn: true, key }; }; window.Stripe.version = 3;" });
    req.abort();
  });
  await page.evaluateOnNewDocument(() => {
    window.__when = { hud: null, stripe: null };
    new MutationObserver(() => {
      if (window.__when.hud === null && document.querySelector(".touch-overlay, .hud")) window.__when.hud = performance.now();
      if (window.__when.stripe === null && document.querySelector('script[src*="js.stripe.com"]')) window.__when.stripe = performance.now();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return page;
}
const when = (page) => page.evaluate(() => window.__when);

const browser = await launch();
try {
  // ── 1. Starting at Origin ──
  const a = await watched(browser, WEB);
  const up = await waitFor(async () => (await when(a)).hud !== null, 90000);
  let w = await when(a);
  check("at Origin: the game is up", !!up);
  check("at Origin: no Stripe script while the game loaded", w.stripe === null || w.stripe > w.hud, JSON.stringify(w));
  const asked = await waitFor(async () => (await when(a)).stripe !== null, 20000);
  w = await when(a);
  check("at Origin: Stripe's script is asked for once the loading screen is gone", !!asked && w.stripe > w.hud, `(loading screen gone at ${Math.round(w.hud)} ms, Stripe asked for at ${Math.round(w.stripe ?? 0)} ms; requests: ${a.asked.length})`);
  await sleep(3000);
  check("at Origin: it is asked for once", a.asked.filter((u) => /stripe\.js|\/v3\/?$/.test(u)).length === 1, a.asked.join(" "));

  // ── 2. Arriving somewhere else ──
  // A world far from Origin (plantWorld puts it at 300, 0, 300), made by a saved player on another page
  const maker = await open(browser, undefined, "phone", await browser.createBrowserContext());
  await waitFor(() => maker.$(".touch-overlay"), 60000);
  await savedPlayer(maker);
  const world = await plantWorld(maker, "Far From Origin");
  const ctx = await browser.createBrowserContext();
  const b = await watched(browser, `${WEB}w/${world}`, ctx);
  const upB = await waitFor(async () => (await when(b)).hud !== null, 90000);
  const inside = await waitFor(() => b.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId === id, world), 40000);
  check("by a link to a far world: the player arrives inside it", !!upB && !!inside);
  await sleep(8000);
  w = await when(b);
  check("by a link to a far world: Stripe's script is not asked for", w.stripe === null && b.asked.length === 0, `${JSON.stringify(w)} ${b.asked.join(" ")}`);

  // ── 3. The donation sheet asks for it ──
  const stripe = await b.evaluate(async () => {
    const s = await (await import("/src/lib/stripe.ts")).getStripe();
    return s ? Object.keys(s) : null;
  });
  w = await when(b);
  check("…until the donation sheet needs it: then it loads", !!stripe && w.stripe !== null && b.asked.length === 1, `${JSON.stringify(stripe)}`);
  const errs = [...a.errors, ...b.errors];
  check("no errors", errs.length === 0, errs.slice(0, 2).join(" | "));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
