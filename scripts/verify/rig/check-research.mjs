// Taking part in research (ResearchChoice.tsx, ResearchAsk.tsx + sync-service
// research-consent.ts) against the real server, at four screen sizes: a guest can't; a
// saved player sees a switch that is off; one tap opens the text and turns nothing on;
// agreeing needs the "18 or older" tick; off is one tap; the 18+ switch is not needed and
// is not touched. Then a player who was in research through the 18+ switch: asked once.
// Screenshots in /tmp/rig<N>/.
//   node scripts/verify/rig/check-research.mjs
import { launch, open, savedPlayer, session, api, waitFor, sleep, VIEWPORTS, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
const rect = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { w: r.width, h: r.height } : null; }, sel);
const click = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const checked = (page, want) => waitFor(() => page.evaluate((w) => document.querySelector("#player-research-switch")?.getAttribute("aria-checked") === w, String(want)), 10000);
const me = async (page) => (await api(page, "/api/player/me")).data;
async function openPanel(page) {
  await waitFor(() => page.$(".pa-chip"));
  await click(page, ".pa-chip");
  await waitFor(() => page.evaluate(() => document.querySelector(".pa-dialog")?.open === true));
  await sleep(600);
}
const ready = (page) => waitFor(() => page.evaluate(() => document.querySelector("#player-research-switch")?.disabled === false));

const browser = await launch();
try {
  {
    const ctx = await browser.createBrowserContext();
    const page = await open(browser, undefined, "phone", ctx);
    await session(page);
    await openPanel(page);
    check(!(await page.$(".pa-research")), "a guest sees no research switch");
    const r = await api(page, "/api/player/research", { join: true, adult: true, version: "2026-12-31" });
    check(r.status === 403 && r.data.error === "sign_in_required", "the server refuses a guest");
    await ctx.close();
  }

  for (const size of Object.keys(VIEWPORTS)) {
    const ctx = await browser.createBrowserContext();
    const page = await open(browser, undefined, size, ctx);
    await savedPlayer(page);
    const [vw] = VIEWPORTS[size];
    await openPanel(page);
    await ready(page);
    check((await text(page, ".pa-research .pa-hint"))?.startsWith("Off"), `[${size}] starts off`);
    check((await me(page)).research.joined === false && (await me(page)).research.ask === false, `[${size}] the server agrees, and a new player is not asked`);
    await page.evaluate(() => document.querySelector(".pa-research").scrollIntoView({ block: "start" }));
    const sw = await rect(page, "#player-research-switch");
    check(sw && sw.w >= 44 && sw.h >= 44, `[${size}] the switch is a 44 px target (${sw?.w}×${sw?.h})`);
    await page.screenshot({ path: `${RIG_DIR}/research-${size}-1-off.png` });

    // One tap opens the text; nothing is on yet
    await click(page, "#player-research-switch");
    await waitFor(() => page.$("#player-research-consent"));
    check((await me(page)).research.joined === false, `[${size}] one tap shows the text and turns nothing on`);
    const sheet = await text(page, "#player-research-consent");
    for (const need of ["What is studied", "How it is kept", "Risks and benefits", "Stopping", "No research ethics board has reviewed", "privacy@aweborn.org", "I am 18 or older."]) {
      check(sheet.includes(need), `[${size}] the text has: ${need}`);
    }
    check(await page.evaluate(() => document.querySelector("#player-research-agree").disabled), `[${size}] "I agree" is off until the 18-or-older box is ticked`);
    const sizes = await page.evaluate(() => [...document.querySelectorAll(".pa-research dd, .pa-research dt, .pa-research .pa-door-note, .pa-research-adult")].map((el) => parseFloat(getComputedStyle(el).fontSize)));
    check(Math.min(...sizes) >= 14, `[${size}] all of it is ≥ 14 px (smallest ${Math.min(...sizes)})`);
    const targets = await Promise.all(["#player-research-agree", "#player-research-decline", ".pa-research-adult"].map((s) => rect(page, s)));
    check(targets.every((t) => t && t.h >= 44), `[${size}] the box and both buttons are 44 px tall (${targets.map((t) => Math.round(t?.h)).join(", ")})`);
    const over = await page.evaluate((vw) => [...document.querySelectorAll(".pa-research *")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5); }).length, vw);
    check(over === 0 && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), `[${size}] nothing runs off the side`);
    await page.screenshot({ path: `${RIG_DIR}/research-${size}-2-reading.png` });
    await page.evaluate(() => document.querySelector("#player-research-agree").scrollIntoView({ block: "end" }));
    await sleep(200);
    await page.screenshot({ path: `${RIG_DIR}/research-${size}-3-agree.png` });

    // The server holds the same line
    const noAdult = await api(page, "/api/player/research", { join: true, adult: false, version: "2026-12-31" });
    check(noAdult.status === 400 && noAdult.data.error === "adult_required", `[${size}] the server refuses a yes without the adult statement`);
    const old = await api(page, "/api/player/research", { join: true, adult: true, version: "2020-01-01" });
    check(old.status === 409 && old.data.error === "old_version", `[${size}] and a yes to an old text`);

    await click(page, ".pa-research-adult-box");
    await waitFor(() => page.evaluate(() => document.querySelector("#player-research-agree").disabled === false));
    await click(page, "#player-research-agree");
    check(await checked(page, true), `[${size}] tick and agree turns it on`);
    const after = await me(page);
    check(after.research.joined === true && after.door.show === false, `[${size}] the server agrees, and the 18+ switch was not needed or touched`);
    check(!(await page.$("#player-research-consent")) && /^You are taking part\./.test(await text(page, ".pa-research .pa-door-note")), `[${size}] the text closes and the note says it is in effect`);
    await sleep(300);
    await page.screenshot({ path: `${RIG_DIR}/research-${size}-4-on.png` });

    await page.reload({ waitUntil: "domcontentloaded" });
    await session(page);
    await openPanel(page);
    check(await checked(page, true), `[${size}] still on after a reload`);
    await ready(page);
    await click(page, "#player-research-switch");
    check((await checked(page, false)) && (await me(page)).research.joined === false, `[${size}] one tap turns it off`);
    check(page.errors.filter((e) => /research/i.test(e)).length === 0, `[${size}] no page errors from it`);
    await ctx.close();
  }

  // A player who was in research through the 18+ switch (the rig's server treats any door as "before the change")
  for (const [size, answer] of [["phone", "no"], ["desktop", "read"]]) {
    const ctx = await browser.createBrowserContext();
    const page = await open(browser, undefined, size, ctx);
    await savedPlayer(page);
    await api(page, "/api/player/door", { show: true });
    check((await me(page)).research.ask === true && (await me(page)).research.joined === false, `[ask ${size}] an earlier candidate is out of research and is to be asked`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await session(page);
    await waitFor(() => page.$("#research-ask"));
    const [vw] = VIEWPORTS[size];
    const box = await page.evaluate(() => { const r = document.querySelector("#research-ask").getBoundingClientRect(); return { l: r.left, r: r.right }; });
    check(box.l >= 0 && box.r <= vw, `[ask ${size}] the question is on screen and inside it`);
    check((await Promise.all(["#research-ask-read", "#research-ask-no"].map((s) => rect(page, s)))).every((t) => t.h >= 44), `[ask ${size}] both buttons are 44 px tall`);
    await page.screenshot({ path: `${RIG_DIR}/research-ask-${size}.png` });
    if (answer === "no") {
      await click(page, "#research-ask-no");
      await waitFor(async () => (await me(page)).research.ask === false);
      check(!(await page.$("#research-ask")) && (await me(page)).research.joined === false, `[ask ${size}] "No thanks" answers it: not in research`);
    } else {
      await click(page, "#research-ask-read");
      await waitFor(() => page.evaluate(() => document.querySelector(".pa-dialog")?.open === true));
      await waitFor(() => page.$("#player-research-consent"));
      check(true, `[ask ${size}] "Read and choose" opens the panel with the text open`);
      await click(page, "#player-research-decline");
      await waitFor(async () => (await me(page)).research.ask === false);
      check((await me(page)).research.joined === false, `[ask ${size}] "No thanks" there answers it`);
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await session(page);
    await sleep(3000);
    check(!(await page.$("#research-ask")) && (await me(page)).door.show === true, `[ask ${size}] not asked again; 18+ content stays on`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
