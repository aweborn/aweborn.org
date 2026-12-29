// "Our Privacy page changed" (2026-12-28): a player who was here before the change is told
// once, in the game; a browser on its first visit is not, and is not shown it later either.
// The card is on screen, readable and clear of the controls at four screen sizes, closes with
// its button and stays closed. Run against the rig (up.sh). `VP=phone|small|landscape|desktop` for one size.
import { launch, open, waitFor, sleep, session, playedBefore, WEB, RIG_DIR, VIEWPORTS } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const KEY = "aweborn.privacy.notice";
const sizes = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);
// On a slow machine a sign-in can run past the game's own time limit and the page stays a guest: load it again
const signedIn = async (page) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await session(page, 45000, 1, { firstTimer: true }).catch(() => null)) return; // the player is as open() made it
    await page.reload({ waitUntil: "domcontentloaded" });
  }
  throw new Error("no session after three tries");
};
const up = async (page) => { await signedIn(page); await waitFor(() => page.$(".hud-overlay"), 120000); await sleep(4000); };
const mark = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);

const browser = await launch();

// 1. A first visit: no notice, and the browser is marked as up to date
const ctx = await browser.createBrowserContext();
let page = await open(browser, WEB, "phone", ctx, { flyLeft: true }); // new, at the portal, the tutorial's card up
await up(page);
check("a first visit shows no notice", !(await page.$("#privacy-notice")));
check("and marks this browser as up to date", (await mark(page)) === "2026-12-28", `(${await mark(page)})`);
await page.reload({ waitUntil: "domcontentloaded" });
await up(page);
check("the same browser, back again with its player, is still not shown it", !(await page.$("#privacy-notice")));

// 2. A returning player who still has the tutorial's card on screen: the notice waits for it
await page.evaluate((k) => localStorage.removeItem(k), KEY);
await page.reload({ waitUntil: "domcontentloaded" });
await up(page);
const waiting = await page.evaluate(() => { const n = document.getElementById("privacy-notice"); return { guide: !!document.getElementById("tutorial-card"), there: !!n, drawn: !!n && n.getClientRects().length > 0 }; });
check("while the tutorial's card is up, the notice is held back", waiting.guide && waiting.there && !waiting.drawn, `(${JSON.stringify(waiting)})`);

// 3. A browser that had its player before the change and has finished the tutorial: the notice, at each size
await playedBefore(page);
await waitFor(() => page.evaluate(() => !document.getElementById("tutorial-card")), 20000);
await page.close();
for (const vp of sizes) {
  page = await open(browser, WEB, vp, ctx);
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await up(page);
  const shown = await waitFor(() => page.evaluate(() => (document.getElementById("privacy-notice")?.getClientRects().length ?? 0) > 0), 30000);
  check(`${vp}: a returning player is shown the notice`, !!shown);
  if (!shown) { await page.close(); continue; }
  await sleep(800);
  const m = await page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
    const hit = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
    const card = document.getElementById("privacy-notice");
    const c = box(card), ok = box(document.getElementById("privacy-notice-ok")), link = box(document.getElementById("privacy-notice-read"));
    // Everything the HUD and the touch controls draw: the smallest visible pieces, so a miss is a real overlap.
    // Left out: a toast that is not showing, and the marker drawn on the locked world, which is in the scene and moves with it
    const controls = [...document.querySelectorAll(".hud-overlay *, .touch-overlay *, .touch-dock *, #onboarding-hint *")]
      .filter((el) => !card.contains(el) && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden" && !el.closest(".touch-toast:not(.touch-toast--visible)") && !el.closest(".hud-crosshair") && ![...el.children].some((k) => k.getClientRects().length))
      .map((el) => ({ name: el.id || String(el.className).split(" ")[0] || el.tagName, ...box(el) })).filter((k) => k.w > 2 && k.h > 2);
    const sizes = [...card.querySelectorAll("h2, li, a, button")].map((el) => parseFloat(getComputedStyle(el).fontSize));
    // Is the card what a finger meets at its own middle and at its button?
    const top = (x, y) => card.contains(document.elementFromPoint(x, y));
    return { c, ok, link, vw: innerWidth, vh: innerHeight, minFont: Math.min(...sizes), text: card.innerText, scrolls: card.scrollHeight > card.clientHeight + 1,
      overlaps: controls.filter((k) => hit(c, k)).map((k) => k.name), controls: controls.length,
      onTop: top(c.x + c.w / 2, c.y + c.h / 2) && top(ok.x + ok.w / 2, ok.y + ok.h / 2), sideways: document.documentElement.scrollWidth > innerWidth,
      href: document.getElementById("privacy-notice-read").getAttribute("href"), target: document.getElementById("privacy-notice-read").target };
  });
  await page.screenshot({ path: `${RIG_DIR}/privacy-notice-${vp}.png` });
  const share = (m.c.w * m.c.h) / (m.vw * m.vh);
  check(`${vp}: the whole card is on screen, no sideways scroll, nothing cut off inside it`, m.c.x >= 6 && m.c.r <= m.vw - 6 && m.c.y >= 0 && m.c.b <= m.vh - 8 && !m.sideways && !m.scrolls, `(${Math.round(m.c.x)},${Math.round(m.c.y)} ${Math.round(m.c.w)}×${Math.round(m.c.h)} of ${m.vw}×${m.vh})`);
  check(`${vp}: text is at least 14 px`, m.minFont >= 14, `(${m.minFont})`);
  check(`${vp}: OK and the link are at least 44 px tall, OK at least 44 wide, 8 px apart`, m.ok.h >= 44 && m.ok.w >= 44 && m.link.h >= 44 && m.ok.x - m.link.r >= 8, `(OK ${Math.round(m.ok.w)}×${Math.round(m.ok.h)}, link ${Math.round(m.link.h)} tall, gap ${Math.round(m.ok.x - m.link.r)})`);
  check(`${vp}: it covers none of the controls or the top corners of the HUD`, m.overlaps.length === 0 && m.controls > 0, `(${m.overlaps.join(", ") || m.controls + " looked at"})`);
  check(`${vp}: it is what a tap meets, and takes under 30% of the screen (the rig's stand-in font is wide; the real one is narrower)`, m.onTop && share < 0.3, `(${Math.round(share * 100)}%)`);
  if (vp === sizes[0]) {
    check("it says both changes, in the agreed words", m.text.includes("Our Privacy page changed") && m.text.includes("advertises on Google, never inside Aweborn")
      && m.text.includes("We may share what we learn across many players, sometimes for a fee. Your information is never sold."));
    check("the link opens the Privacy page in a new tab", m.href === "/privacy.html" && m.target === "_blank");
  }
  // Left open it stays for the next size; closed at the last one
  if (vp === sizes.at(-1)) {
    const before = requests.length;
    if (VIEWPORTS[vp][2]) await page.tap("#privacy-notice-ok"); else await page.click("#privacy-notice-ok");
    await sleep(600);
    check("OK closes it and marks the browser", !(await page.$("#privacy-notice")) && (await mark(page)) === "2026-12-28");
    check("closing it sends nothing about it", !requests.slice(before).some((u) => /privacy|notice/i.test(u)), `(${requests.length - before} request(s) after)`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await up(page);
    check("it does not come back", !(await page.$("#privacy-notice")));
  }
  await page.close();
}

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
