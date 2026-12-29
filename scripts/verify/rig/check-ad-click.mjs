// Ads that lead to Aweborn (2026-12-27): a visit that arrives with Google's click code in the
// address hands it to our own server and nothing else; the code leaves the address bar and is
// not stored on the device; no request goes to Google; the file Google Ads fetches is empty
// until that player is saved, and then holds the code, the conversion's name and the time,
// nothing more. Global Privacy Control, a saved player and a plain arrival keep nothing.
// Run against the rig (up.sh sets the file's password to `dev-ads`). Start from a fresh database.
import { launch, open, sleep, waitFor, session, savedPlayer, WEB, SYNC, RIG_DIR, VIEWPORTS } from "./browser.mjs";
import { DatabaseSync } from "node:sqlite";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const read = (sql) => {
  const db = new DatabaseSync(process.env.DB_PATH ?? `${RIG_DIR}/universe.db`, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
};
const clicks = () => read("SELECT * FROM ad_clicks ORDER BY clicked_at");
const file = (password = "dev-ads") => fetch(`${SYNC}/api/ads/conversions.csv`, password === null ? {} : { headers: { Authorization: "Basic " + Buffer.from(`google-ads:${password}`).toString("base64") } });
const HEADER = "Parameters:TimeZone=+0000\nGoogle Click ID,Conversion Name,Conversion Time\n";
const CODE = "Cj0KCQiA_rigClickCode-AbC123xyz_" + Date.now();
const CODE_2 = "EAIaIQobChMI_rigSecondCode-456_" + Date.now();
const GOOGLE = /google|doubleclick|gstatic|googletagmanager|g\.co\b/i;

/** Open the game at an address and note every request the page makes. */
async function arrive(browser, ctx, search, prepare) {
  const requests = [];
  const p = await open(browser, "about:blank", "phone", ctx);
  if (prepare) await prepare(p);
  p.on("request", (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? "" }));
  // On a slow machine the first sign-in after the rig starts can run past the game's own time limit, and
  // that page load then stays a guest for good. Open the address again, as a person would.
  let playerId = null;
  for (let attempt = 0; attempt < 3 && !playerId; attempt++) {
    requests.length = 0;
    await p.goto(WEB + search, { waitUntil: "domcontentloaded" });
    playerId = await session(p, 45000, 1).catch(() => null);
  }
  if (!playerId) throw new Error("no session after three tries");
  await sleep(2500);
  return { page: p, requests, playerId, posts: () => requests.filter((r) => r.url.endsWith("/api/ads/click")) };
}

const browser = await launch();
const before = clicks().length;

// 1. A new visitor arrives from an ad
const ctxA = await browser.createBrowserContext();
const a = await arrive(browser, ctxA, `?gclid=${CODE}&keep=1`);
const address = await a.page.evaluate(() => location.href);
check("the code is gone from the address bar, the rest of the address is as it was", !address.includes("gclid") && !address.includes(CODE) && address.includes("keep=1"), `(${address})`);
check("the page handed the code to our own server, once", a.posts().length === 1 && a.posts()[0].url.startsWith(SYNC) && a.posts()[0].body === JSON.stringify({ gclid: CODE }), `(${a.posts().length} request(s))`);
let rows = clicks();
const row = rows.find((r) => r.code === CODE);
check("the server keeps the code with the arrival time and the visitor's player, not saved", rows.length === before + 1 && row?.player_id === a.playerId && Math.abs(Date.now() - row.clicked_at) < 60_000 && row.saved_at === null);
const onDevice = await a.page.evaluate(() => JSON.stringify([document.cookie, Object.entries(localStorage), Object.entries(sessionStorage)]));
const cookies = JSON.stringify(await ctxA.cookies());
check("the code is not in a cookie or in the browser's storage", !onDevice.includes(CODE) && !cookies.includes(CODE));
const toGoogle = a.requests.filter((r) => GOOGLE.test(new URL(r.url).hostname));
check("no request went to Google", toGoogle.length === 0, toGoogle.length ? `(${toGoogle.map((r) => r.url).join(", ")})` : `(${a.requests.length} requests looked at)`);
const elsewhere = a.requests.filter((r) => r.url.includes(CODE) && !r.url.endsWith("/api/ads/click") && r.url !== WEB + `?gclid=${CODE}&keep=1`);
const inBodies = a.requests.filter((r) => r.body.includes(CODE) && !r.url.endsWith("/api/ads/click"));
check("the code appears in no other request", elsewhere.length === 0 && inBodies.length === 0, `(${[...elsewhere, ...inBodies].map((r) => r.url).join(", ")})`);

// 1b. Before they save, the Save panel says what saving reports (Alex, 2026-12-28), at four sizes
const openPanel = async (page) => { await waitFor(() => page.$(".pa-chip"), 60000); await page.evaluate(() => document.querySelector(".pa-chip").click()); await sleep(1500); };
const adNote = (page) => page.evaluate(() => {
  const n = document.getElementById("player-ad-notice");
  if (!n || !n.getClientRects().length) return null;
  const d = n.closest("dialog").getBoundingClientRect(), r = n.getBoundingClientRect(), l = document.getElementById("player-ad-privacy");
  const save = document.querySelector("#player-save-passkey, #player-google, #player-tabpanel input, #player-tabpanel button:not(.pa-link)")?.getBoundingClientRect();
  return { text: n.querySelector("span").textContent, href: l.getAttribute("href"), linkH: l.getBoundingClientRect().height,
    font: Math.min(parseFloat(getComputedStyle(n).fontSize), parseFloat(getComputedStyle(l).fontSize)),
    inside: r.left >= d.left && r.right <= d.right + 0.5, sideways: document.documentElement.scrollWidth > innerWidth,
    aboveSave: !!save && r.bottom <= save.top + 0.5 };
});
for (const vp of Object.keys(VIEWPORTS)) {
  const [width, height, touch] = VIEWPORTS[vp];
  await a.page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
  await sleep(500);
  if (!(await a.page.evaluate(() => document.querySelector("dialog[open]")))) await openPanel(a.page);
  const n = await waitFor(() => adNote(a.page), 15000);
  await a.page.screenshot({ path: `${RIG_DIR}/ad-save-note-${vp}.png` });
  check(`Save panel at ${vp}: the line is there, above the ways to save, inside the panel, at least 14 px, its link at least 44 px tall`,
    !!n && n.text === "You came from one of our ads on Google. If you save a player, we tell Google the ad worked." && n.href === "/privacy.html#ads" && n.font >= 14 && n.linkH >= 44 && n.inside && !n.sideways && n.aboveSave, `(${JSON.stringify(n)})`);
}
await a.page.evaluate(() => document.getElementById("player-tab-signin").click());
await sleep(400);
check("it is not on the Returning tab: signing in to a player you had is not counted", (await adNote(a.page)) === null);
await a.page.evaluate(() => { document.getElementById("player-tab-save").click(); });
await a.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await a.page.evaluate(() => document.querySelector("dialog[open]")?.close());

// 2. The file: needs the password; nothing in it until the player is saved
check("the file needs the password", (await file(null)).status === 401 && (await file("wrong")).status === 401);
let res = await file();
check("with it, the file is the header alone: an arrival that saved no player is not reported", res.status === 200 && (await res.text()) === HEADER && res.headers.get("content-type").startsWith("text/csv"));

// 3. The visitor saves their player (the real sign-in, an e-mail code)
const savedId = await savedPlayer(a.page);
check("saving kept the same player", savedId === a.playerId);
const text = await (await file()).text();
const lines = text.slice(HEADER.length).trim().split("\n").filter(Boolean);
const mine = lines.find((l) => l.startsWith(CODE + ","));
check("now the file has one line for it: the code, the conversion's name, a time in UTC", text.startsWith(HEADER) && /^[A-Za-z0-9_-]+,Saved player,\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(mine ?? ""), `(${mine})`);
const when = mine ? Date.parse(mine.split(",")[2].replace(" ", "T") + "Z") : 0;
check("the time is the time of saving, after the tap", Math.abs(Date.now() - when) < 120_000 && when >= Math.floor(row.clicked_at / 1000) * 1000);
const emails = read(`SELECT email FROM "user"`).map((u) => u.email);
check("the file holds no player id and no e-mail address", !text.includes(a.playerId) && !emails.some((e) => e && text.includes(e)) && !text.includes("@"));
check("every line has three fields", lines.every((l) => l.split(",").length === 3));

// 4. The saved player taps an ad again: nothing is sent or kept
const requestsAgain = [];
a.page.on("request", (r) => requestsAgain.push(`${r.method()} ${r.url()}`));
await a.page.goto(WEB + `?gclid=${CODE_2}`, { waitUntil: "domcontentloaded" });
await session(a.page);
await sleep(2500);
const pendingNow = await a.page.evaluate(async (u) => (await (await fetch(u, { credentials: "include" })).json()).pending, `${SYNC}/api/ads/click`);
check("once saved, nothing is pending for that player", pendingNow === false);
check("a saved player's later tap is not sent", !requestsAgain.some((u) => u.startsWith("POST") && u.endsWith("/api/ads/click")) && !(await a.page.evaluate(() => location.href)).includes("gclid"));
check("and nothing changed on the server", clicks().length === before + 1 && !clicks().some((r) => r.code === CODE_2));

// 5. How the session is described: "ad", and the code is nowhere in the session record
await sleep(5000);
await a.page.close({ runBeforeUnload: true });
await sleep(1500);
const sessions = read("SELECT * FROM play_sessions");
check("the session record says the visit began at an ad", sessions.some((s) => s.player_id === a.playerId && s.entry === "ad"));
check("the session record does not hold the code", !JSON.stringify(sessions).includes(CODE) && !JSON.stringify(sessions).includes(CODE_2));

// 6. Global Privacy Control: the page does not send the code; if a browser sends it anyway, the server drops it
const ctxB = await browser.createBrowserContext();
const b = await arrive(browser, ctxB, `?gclid=${CODE_2}`, (p) => p.evaluateOnNewDocument(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true })));
check("with Global Privacy Control on, the page sends nothing", b.posts().length === 0 && !(await b.page.evaluate(() => location.href)).includes("gclid"));
await openPanel(b.page);
check("with Global Privacy Control on, the Save panel has no such line: nothing would be reported", (await adNote(b.page)) === null && !!(await b.page.$("#player-tabpanel")));
// The same player's session, used from here so the request can carry the header a browser with the signal on sends
const cookie = (await ctxB.cookies()).map((k) => `${k.name}=${k.value}`).join("; ");
const asB = (code, extra = {}) => fetch(`${SYNC}/api/ads/click`, { method: "POST", headers: { "Content-Type": "text/plain", Origin: new URL(WEB).origin, Cookie: cookie, ...extra }, body: JSON.stringify({ gclid: code }) });
const withSignal = await asB(CODE_2 + "x", { "Sec-GPC": "1" });
check("a request that carries Sec-GPC: 1 is answered and its code dropped", withSignal.status === 204 && !clicks().some((r) => r.player_id === b.playerId));
const without = await asB(CODE_2);
check("without the signal the same player's code is kept (so the check above means something)", without.status === 204 && clicks().some((r) => r.code === CODE_2 && r.player_id === b.playerId));
await b.page.close(); // this machine draws slowly: one game page at a time
// 6b. A device set to a European time zone: the page drops the code
const ctxE = await browser.createBrowserContext();
const e = await arrive(browser, ctxE, `?gclid=${CODE_2}e`, (p) => p.emulateTimezone("Europe/Berlin"));
check("with a European time zone, the page sends nothing and the address is still cleaned", e.posts().length === 0 && !(await e.page.evaluate(() => location.href)).includes("gclid") && !clicks().some((r) => r.code === CODE_2 + "e"));
const zones = await e.page.evaluate(async () => {
  const { europeanTimeZone: z } = await import("/src/lib/adClick.ts");
  return [z("Europe/London"), z("Europe/Zurich"), z("Atlantic/Reykjavik"), z("Asia/Nicosia"), z("America/New_York"), z("America/Los_Angeles"), z("UTC"), z("Asia/Tokyo")];
});
check("European zones are told from the others", JSON.stringify(zones) === JSON.stringify([true, true, true, true, false, false, false, false]), `(${zones})`);

// 6c. The Privacy page at four sizes: the new section is there, its links land, nothing runs off the side
for (const vp of ["phone", "small", "landscape", "desktop"]) {
  const pp = await open(browser, WEB + "privacy.html#ads", vp, ctxE);
  // The jump to the heading can come a moment after the page (2026-12-28: read once at -4347 px on a busy machine)
  await waitFor(() => pp.evaluate(() => { const t = document.getElementById("ads")?.getBoundingClientRect().top; return t >= 0 && t < 400; }), 8000);
  await sleep(600);
  const m = await pp.evaluate(() => {
    const h = document.getElementById("ads");
    const body = Math.min(...[...document.querySelectorAll("main p, main li")].map((n) => parseFloat(getComputedStyle(n).fontSize)));
    return { heading: h?.textContent, top: h?.getBoundingClientRect().top, overflow: document.documentElement.scrollWidth - window.innerWidth, body,
      links: [...document.querySelectorAll('a[href^="#"]')].filter((l) => !document.getElementById(l.getAttribute("href").slice(1))).map((l) => l.getAttribute("href")),
      bullets: h?.nextElementSibling?.nextElementSibling?.querySelectorAll("li").length };
  });
  await pp.screenshot({ path: `${RIG_DIR}/privacy-ads-${vp}.png` });
  check(`Privacy at ${vp}: "Ads that lead to Aweborn" is there and in view, no sideways scroll, text at least 14 px, every in-page link lands`,
    m.heading === "Ads that lead to Aweborn" && m.top >= 0 && m.top < 400 && m.overflow <= 0 && m.body >= 14 && m.links.length === 0 && m.bullets === 8, `(${JSON.stringify(m)})`);
  await pp.close();
}

await e.page.close();
// 7. A plain arrival
const ctxD = await browser.createBrowserContext();
const d = await arrive(browser, ctxD, "");
check("a visit with no code sends nothing", d.posts().length === 0);
await openPanel(d.page);
check("and its Save panel has no such line", (await adNote(d.page)) === null && !!(await d.page.$("#player-tabpanel")));

// 8. What the server refuses
const post = (body, origin) => fetch(`${SYNC}/api/ads/click`, { method: "POST", headers: { "Content-Type": "text/plain", ...(origin ? { Origin: origin } : {}) }, body });
const n = clicks().length;
check("another site's page is refused", (await post(JSON.stringify({ gclid: CODE }), "https://example.com")).status === 403);
check("something that is not a code is refused", (await post(JSON.stringify({ gclid: "a,b\nc" }), new URL(WEB).origin)).status === 400);
check("a code with no session is answered and not kept", (await post(JSON.stringify({ gclid: CODE + "z" }), new URL(WEB).origin)).status === 204 && clicks().length === n);
check("the public stats say nothing about ads", !/ad_?click|conversion/i.test(await (await fetch(`${SYNC}/stats`)).text()));

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
