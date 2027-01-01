// Sandbox rig: who Aweborn is, on the site (2026-12-30 and 2027-01-01; Google Ad Grants' website policy, AWE-144).
//
// The pages about Aweborn (about, programs, contact, giving) came with commit 3fa1787. This
// checks what holds them together and what was added after:
// - every text page, Terms, Privacy and the "not found" page included, carries the same menu
//   (About, What we do, Giving, Contact) on one row, inside the screen, its own name marked;
//   every link on them that points into the site leads to a file that exists; robots.txt and
//   sitemap.xml are real files and the sitemap lists pages that exist;
// - the game's first screen: a first-timer in Firstlight sees the mission line and a link to
//   the About page without opening anything; the strip is on screen, clear of the tutorial's
//   card, the stick and the top chips; it goes when the first step is done; the wordmark leads
//   to the About page afterwards, and on a phone so does ••• More;
// - the loading screen in the page itself (index.html) carries the links, inside the screen.
//
//   RIG_N=6 scripts/verify/rig/up.sh && RIG_N=6 node scripts/verify/rig/check-about.mjs
//   VP=phone|small|landscape|desktop for one size (default: all four)
// Screenshots: /tmp/rig<N>/about-<what>-<size>.png
//
// Not covered here: the live site's answers (status 404 for a missing address is CloudFront's,
// infra/cloudformation.yml; see infra/test/site-routes.test.mjs for the routing function).
import { readFileSync, existsSync } from "node:fs";
import { launch, open, sleep, waitFor, store, VIEWPORTS, RIG_DIR, WEB } from "./browser.mjs";

const sizes = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);
const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7"; // shared/crdt-schema.ts → ORIGIN_WORLD_ID
const ABOUT_SHORT = /ABOUT_SHORT = '([^']+)'/.exec(readFileSync(new URL("../../../src/lib/about.ts", import.meta.url), "utf8"))[1];
const ABOUT_LINE = /'(Aweborn is a 501[^']+)'/.exec(readFileSync(new URL("../../../src/lib/about.ts", import.meta.url), "utf8"))[1];
const PAGES = ["about", "programs", "contact", "giving", "privacy", "terms", "404"];
const MENU = { about: "About", programs: "What we do", giving: "Giving", contact: "Contact" };
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; }, sel);
const onScreen = (b) => !!b && b.left >= 0 && b.top >= 0 && b.right <= b.vw + 0.5 && b.bottom <= b.vh + 0.5;
const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const fmt = (b) => (b ? `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.w)}x${Math.round(b.h)}` : "none");

const browser = await launch();

// ── 1. Files ──
const pub = (f) => new URL(`../../../public/${f}`, import.meta.url);
check("robots.txt is a file and names the sitemap", existsSync(pub("robots.txt")) && /Sitemap: https:\/\/aweborn\.org\/sitemap\.xml/.test(readFileSync(pub("robots.txt"), "utf8")));
const locs = [...readFileSync(pub("sitemap.xml"), "utf8").matchAll(/<loc>https:\/\/aweborn\.org\/([^<]*)<\/loc>/g)].map((m) => m[1]);
check("the sitemap lists the home page and the six text pages, all files that exist", locs.length === 7 && locs.every((l) => l === "" || existsSync(pub(l))), locs.join(" "));
const index = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
check("the home page's own HTML links to the four pages about Aweborn", Object.keys(MENU).every((p) => index.includes(`<a href="/${p}.html"`)));
check("the \"not found\" page is kept out of search results", /<meta name="robots" content="noindex"/.test(readFileSync(pub("404.html"), "utf8")));

// ── 2. The text pages, every size ──
for (const size of sizes) {
  const [width, height, touch] = VIEWPORTS[size];
  for (const pg of PAGES) {
    const page = await browser.newPage();
    await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
    await page.goto(`${WEB}${pg}.html`, { waitUntil: "networkidle0" });
    const r = await page.evaluate(() => ({
      links: [...document.querySelectorAll(".legal-nav a")].map((a) => { const r = a.getBoundingClientRect(); return { t: a.textContent, href: a.getAttribute("href"), w: r.width, hit: r.height, left: r.left, right: r.right, mid: (r.top + r.bottom) / 2 }; }),
      internal: [...new Set([...document.querySelectorAll("a[href^='/']")].map((a) => a.getAttribute("href").split("#")[0]))],
      sideways: document.documentElement.scrollWidth > innerWidth,
      title: getComputedStyle(document.querySelector("h1")).backgroundImage.startsWith("linear"),
      current: document.querySelector(".legal-nav [aria-current='page']")?.textContent ?? null,
      text: parseFloat(getComputedStyle(document.querySelector("main p")).fontSize),
    }));
    const names = r.links.map((l) => l.t).join(" ");
    const oneRow = r.links.every((l) => Math.abs(l.mid - r.links[0].mid) < 4);
    check(`${pg} @ ${size}: the menu is About, What we do, Giving, Contact on one row, inside the screen, each at least 40px high`,
      names === Object.values(MENU).join(" ") && oneRow && r.links.every((l) => l.hit >= 40 && l.left >= 0 && l.right <= width),
      r.links.map((l) => `${l.t} ${Math.round(l.w)}x${Math.round(l.hit)}`).join(" | "));
    check(`${pg} @ ${size}: no sideways scroll, the title is drawn, text at least 14px, its own name marked`,
      !r.sideways && r.title && r.text >= 14 && r.current === (MENU[pg] ?? null), `current=${r.current} text=${r.text}`);
    const missing = r.internal.filter((h) => h !== "/" && !existsSync(pub(h.slice(1))));
    check(`${pg} @ ${size}: every link into the site leads to a file that exists`, missing.length === 0, missing.join(" "));
    if (pg === "terms" || pg === "404") await page.screenshot({ path: `${RIG_DIR}/about-page-${pg}-${size}.png`, fullPage: true });
    await page.close();
  }
}

// ── 3. The game's first screen ──
for (const size of sizes) {
  const touch = VIEWPORTS[size][2];
  const ctx = await browser.createBrowserContext();
  const page = await open(browser, WEB, size, ctx, { firstTimer: true });
  const step = () => store(page, "stores/tutorialStore", "useTutorialStore", (s) => s.step);
  const world = () => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId);
  const there = await waitFor(async () => (await world()) === ORIGIN && (await step()) === "walk" && (await box(page, "#tutorial-card")) && (await box(page, "#about-strip")), 300000); // this server draws slowly, more so with other work running beside it
  // The rig serves the game without its fonts, and the server's stand-in is wider than Inter.
  // Sizes are measured in the game's real font, from the site's own files.
  await page.evaluate(async () => {
    for (const [family, file] of [["Inter", "inter-latin-wght-normal"], ["Outfit", "outfit-latin-wght-normal"]]) {
      const face = new FontFace(family, `url(/fonts/${file}.woff2)`, { weight: "100 900" });
      await face.load(); document.fonts.add(face);
    }
    await new Promise((r) => setTimeout(r, 300));
  });
  if (!there) console.log(`  (waited 300 s: world ${await world()}, step ${await step()}, card ${!!(await box(page, "#tutorial-card"))}, strip ${!!(await box(page, "#about-strip"))})`);
  await sleep(1500); // the strip's own fade-in
  const strip = await box(page, "#about-strip"), card = await box(page, "#tutorial-card");
  // The link is drawn as text at the end of the line; what a thumb hits is its ::after
  const link = await page.evaluate(() => { const a = document.querySelector("#about-strip-link"); if (!a) return null; const r = a.getBoundingClientRect(), af = getComputedStyle(a, "::after"); const dy = -parseFloat(af.top) || 0, dx = -parseFloat(af.left) || 0; return { left: r.left - dx, top: r.top - dy, right: r.right + dx, bottom: r.bottom + dy, w: r.width + 2 * dx, h: r.height + 2 * dy, vw: innerWidth, vh: innerHeight }; });
  const text = await page.evaluate(() => document.querySelector("#about-strip")?.innerText ?? ""); // what is drawn: the whole line at a desk, the short form on a phone
  check(`first screen @ ${size}: ${touch ? "what Aweborn is, in short," : "the mission line"} and a link to the About page are on screen with nothing opened`, !!there && text.startsWith(touch ? ABOUT_SHORT : ABOUT_LINE) && !(touch && text.includes("Our mission")) && onScreen(strip) && onScreen(link), `strip ${fmt(strip)}`);
  check(`first screen @ ${size}: the link is a touch target and leads to /about.html`, !!link && link.h >= 44 && link.w >= 44 && (await page.evaluate(() => document.querySelector("#about-strip-link")?.getAttribute("href"))) === "/about.html", fmt(link));
  check(`first screen @ ${size}: the strip is clear of the tutorial's card`, !!card && !overlap(strip, card), `card ${fmt(card)}`);
  const others = touch ? ["#touch-stick-left", ".hud-brand", ".hud-top-right > *"] : [".hud-top-left", ".hud-top-right > *", ".hud-bottom-left > *", "#create-open", ".chat-toggle"];
  for (const sel of others) { const b = await box(page, sel); if (b) check(`first screen @ ${size}: the strip is clear of ${sel}`, !overlap(strip, b), fmt(b)); }
  // AGENTS.md, rule 6: what is drawn over the world stays within a quarter of the screen while
  // playing. The card, the stick and the top row take most of that by themselves; the strip has to fit in the rest.
  if (touch && strip) {
    const parts = [strip, card, await box(page, "#touch-stick-left"), await box(page, ".hud-top-right > *"), await box(page, ".hud-brand")].filter(Boolean);
    const share = parts.reduce((a, b) => a + b.w * b.h, 0) / (strip.vw * strip.vh);
    check(`first screen @ ${size}: card, strip, stick and top row together cover a quarter of the screen or less`, share <= 0.25, `${(share * 100).toFixed(1)}%, the strip alone ${((strip.w * strip.h) / (strip.vw * strip.vh) * 100).toFixed(1)}%`);
  }
  check(`first screen @ ${size}: the strip takes under 5% of the screen`, !!strip && (strip.w * strip.h) / (strip.vw * strip.vh) < 0.05, strip ? ((strip.w * strip.h) / (strip.vw * strip.vh)).toFixed(3) : "");
  const size14 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".about-strip__line") ?? document.body).fontSize));
  check(`first screen @ ${size}: the line is at least 14px`, size14 >= 14, String(size14));
  await page.screenshot({ path: `${RIG_DIR}/about-first-screen-${size}.png` });

  // The wordmark, always
  const brand = await page.evaluate(() => { const a = document.querySelector("a#hud-about"); if (!a) return null; const r = a.getBoundingClientRect(); const pad = parseFloat(getComputedStyle(a, "::after").top) || 0; return { href: a.getAttribute("href"), hit: r.height - 2 * pad, target: a.target }; });
  check(`first screen @ ${size}: the wordmark leads to the About page in a new tab, a 44px target`, brand?.href === "/about.html" && brand.target === "_blank" && brand.hit >= 44, JSON.stringify(brand));
  if (!touch) check(`first screen @ ${size}: the word "About" stands beside the wordmark`, onScreen(await box(page, "#hud-about-word")));

  // Walk: the first step is done and the strip goes
  await page.keyboard.down("KeyW");
  const moved = await waitFor(async () => (await step()) !== "walk", 90000);
  await page.keyboard.up("KeyW");
  await sleep(500);
  check(`first screen @ ${size}: once the first step is done the strip is gone, and the card is still there`, !!moved && !(await box(page, "#about-strip")) && !!(await box(page, "#tutorial-card")), `step ${await step()}`);
  check(`first screen @ ${size}: no page errors`, page.errors.filter((e) => !/404|Failed to load resource/.test(e)).length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ── 4. A player who has played before, on a phone: ••• More → About Aweborn; no strip ──
if (sizes.includes("phone")) {
  const ctx = await browser.createBrowserContext();
  const page = await open(browser, WEB, "phone", ctx);
  await waitFor(() => page.$(".touch-dock"), 90000);
  await sleep(2000);
  check("played before @ phone: no strip", !(await box(page, "#about-strip")));
  const more = await page.evaluateHandle(() => [...document.querySelectorAll(".touch-dock-btn")].find((b) => /More/.test(b.textContent)));
  await more.asElement()?.tap();
  const row = await waitFor(() => box(page, "#more-about"), 10000);
  await page.evaluate(() => document.querySelector("#more-about")?.scrollIntoView({ block: "center" }));
  await sleep(400);
  const r = await box(page, "#more-about");
  check("played before @ phone: ••• More has About Aweborn, a touch target that leads to /about.html", !!row && !!r && r.h >= 44 && (await page.evaluate(() => document.querySelector("#more-about").getAttribute("href"))) === "/about.html", fmt(r));
  await page.screenshot({ path: `${RIG_DIR}/about-more-phone.png` });
  await ctx.close();
}

// ── 5. The loading screen in the page itself, before any code runs ──
for (const size of sizes) {
  const [width, height, touch] = VIEWPORTS[size];
  const page = await browser.newPage();
  await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
  await page.setJavaScriptEnabled(false);
  await page.goto(WEB, { waitUntil: "domcontentloaded" });
  const r = await page.evaluate(() => {
    const rect = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; };
    return { logo: rect(document.querySelector(".boot-logo")), about: rect(document.querySelector(".boot-about")), links: [...document.querySelectorAll(".boot-links a")].map((a) => ({ ...rect(a), t: a.textContent })), vh: innerHeight, vw: innerWidth };
  });
  const over = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  check(`loading screen @ ${size}: four links to the pages about Aweborn, inside the screen, clear of the wordmark and of the mission line`,
    r.links.map((l) => l.t).join(" ") === Object.values(MENU).join(" ") && r.links.every((l) => l.top >= 0 && l.left >= 0 && l.right <= r.vw && l.bottom <= r.vh && !over(l, r.logo) && !over(l, r.about)),
    r.links.map((l) => `${Math.round(l.w)}x${Math.round(l.h)}@${Math.round(l.left)},${Math.round(l.top)}`).join(" "));
  await page.screenshot({ path: `${RIG_DIR}/about-loading-${size}.png` });
  await page.close();
}

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
