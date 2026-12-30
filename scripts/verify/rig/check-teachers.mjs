// Sandbox rig: Firstlight's teachers, the optional tutorials (Phase 11, slice 4), against the real server and app.
//
// A player who has done the required set finds the making tools locked, each naming its teacher.
// They walk up to the Terrain teacher beside Origin's door: the button says TALK, the sheet shows
// the teacher's fixed lines and "Show me", and that opens Plan for good, for no awe. A locked
// Create, tapped out in space, opens Your journey with "Take me to the Making teacher", which puts
// them in front of that teacher. A reload keeps what was shown. A first-timer who walks up to a
// teacher before their first flight is told to come back, and the server says the same.
//
//   RIG_N=4 scripts/verify/rig/up.sh && RIG_N=4 VP=phone node scripts/verify/rig/check-teachers.mjs
//   VP = phone (default) | small | landscape | desktop
// Screenshots: /tmp/rig<N>/teachers-<size>-<step>.png
import { launch, open, sleep, session, waitFor, standAt, store, RIG_DIR, WEB, SYNC } from "./browser.mjs";

const size = process.env.VP ?? "phone";
const touch = size !== "desktop";
const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7"; // shared/crdt-schema.ts → ORIGIN_WORLD_ID
// shared/teachers.ts → TEACHERS
const T = { world: { x: -4.6, z: 18 }, terrain: { x: -4.6, z: 12 }, making: { x: 18, z: 11.5 }, games: { x: 18, z: 16.5 } };
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const ready = (page) => waitFor(() => page.$(touch ? ".touch-overlay" : ".canvas-container canvas"), 60000);
const shot = (page, step) => page.screenshot({ path: `${RIG_DIR}/teachers-${size}-${step}.png` });
const view = (page) => store(page, "stores/progressStore", "useProgressStore", (s) => s.view && { chapter: s.view.chapter, xp: s.view.xp, requiredDone: s.view.requiredDone, taught: Object.keys(s.view.stats.taught ?? {}).sort().join(",") });
const world = (page) => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId);
const sheet = (page) => store(page, "stores/sheetStore", "useSheetStore", (s) => s.sheet);
const origin = (page) => store(page, "stores/originStore", "useOriginStore", (s) => ({ near: s.nearTeacher, talkingTo: s.talkingTo }));
const lockOf = (page, tool) => page.evaluate(async (tool) => (await import("/src/stores/progressStore.ts")).toolLockNow(tool), tool);
const at = (page) => page.evaluate(async () => { const s = (await import("/src/systems/InteriorController.ts")).interiorController.state; return { x: s.x, z: s.z, fx: s.fx, fz: s.fz }; });
const journeyOpen = (page) => page.evaluate(() => !!document.querySelector("#journey-dialog")?.open);
const text = (page, sel) => page.evaluate((sel) => document.querySelector(sel)?.textContent ?? null, sel);
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: e.offsetHeight, vw: innerWidth, vh: innerHeight }; }, sel);
const onScreen = (b) => !!b && b.left >= 0 && b.top >= 0 && b.right <= b.vw + 0.5 && b.bottom <= b.vh + 0.5;
const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const click = (page, sel) => page.evaluate((sel) => document.querySelector(sel).click(), sel);
const buttonText = (page) => page.evaluate(() => { const b = document.querySelector("#touch-btn-enter"); return b ? { text: b.textContent, aria: b.getAttribute("aria-label") } : null; });
/** Press the button that uses whatever is in reach: the touch button on a phone, the key at a desk (held until a frame has seen it). */
async function pressUse(page) {
  if (touch) return (await page.$("#touch-btn-enter")).tap();
  await page.keyboard.down("KeyC");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  await page.keyboard.up("KeyC");
}
/** Stand two steps from a teacher, on the street's side. */
const standBy = async (page, t) => { await standAt(page, t.x + (t.x < 0 ? 1.2 : -1.2), 0, t.z); };
/** The teacher's sheet on this screen: inside it, its buttons big enough, clear of the thumbs. */
async function sheetFits(page, label, buttons) {
  const s = await box(page, "#teacher-sheet");
  check(`${label}: the sheet is on screen`, onScreen(s), JSON.stringify(s));
  for (const sel of buttons) {
    const b = await box(page, sel);
    check(`${label}: ${sel} is on screen and at least 44 px tall`, onScreen(b) && b.h >= 44 && b.w >= 44, JSON.stringify(b));
  }
  const font = await page.evaluate(() => Math.min(...[...document.querySelectorAll("#teacher-sheet .wellkeeper-line, #teacher-offer")].map((e) => parseFloat(getComputedStyle(e).fontSize))));
  check(`${label}: its words are 14 px or more`, font >= 14, `${font} px`);
  const fits = await page.evaluate(() => { const b = document.querySelector("#teacher-sheet .wellkeeper-body"); return b.scrollHeight <= b.clientHeight + 1; });
  check(`${label}: the lines show without scrolling`, fits);
  if (touch) {
    const hits = [];
    for (const sel of [".touch-joystick-base", "#touch-btn-enter", "#touch-btn-jump", "#touch-btn-brake", ".touch-dock"]) if (overlap(s, await box(page, sel))) hits.push(sel);
    check(`${label}: the sheet covers no control`, hits.length === 0, hits.join(","));
  }
}

const browser = await launch();
const errors = [];
async function openPlayer(ctx, opts) {
  const p = await open(browser, WEB, size, ctx, opts);
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => { if (r.status() >= 400 && !/@fontsource/.test(r.url()) && !/progress\/taught/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  await ready(p);
  await session(p, 40000, 5, opts);
  await ready(p);
  return p;
}
/** A first-timer is landed in Firstlight; on a slow machine that can be the late landing, or the card's "Take me there". */
async function inFirstlight(page) {
  if (await waitFor(async () => (await world(page)) === ORIGIN, 40000)) return true;
  if (await page.$("#tutorial-back")) await click(page, "#tutorial-back");
  return !!(await waitFor(async () => (await world(page)) === ORIGIN, 40000));
}

// ── 1. The required set is done: each making tool names its teacher ──
const ctx = await browser.createBrowserContext();
const page = await openPlayer(ctx, { firstTimer: true });
check("a first-timer lands in Firstlight", await inFirstlight(page));
await waitFor(() => page.$("#tutorial-skip"), 40000);
// The required steps done, not skipped: reported the way the app reports a skill. ("I've played before" would count
// the four tools as shown too, and leave the teachers nothing to show: check-ladder-locks.mjs holds that.)
await page.evaluate(async (auth) => {
  await fetch(`${auth}/api/player/progress/report`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ skills: ["walk", "sprint", "jump", "place", "leave", "move"] }) });
  await (await import("/src/stores/progressStore.ts")).refreshProgress();
}, SYNC);
check("the required steps are done", !!(await waitFor(async () => (await view(page))?.requiredDone, 20000)), JSON.stringify(await view(page)));
// Awe for arriving (a first sighting, a first entering) can still be on its way: wait until it has stood still for a while
let start = await view(page);
for (let same = 0; same < 4;) { await sleep(2000); const now = await view(page); same = now.xp === start.xp ? same + 1 : 0; start = now; }
check("no tool has been shown yet", start.taught === "", start.taught);
const WORDS = {
  plant: /^Plant a world unlocks when the World teacher in Firstlight shows it to you\.$/,
  plan: /^Plan unlocks when the Terrain teacher in Firstlight shows it to you\.$/,
  create: /^Create unlocks when the Making teacher in Firstlight shows it to you\.$/,
  game: /unlocks when the Games teacher in Firstlight shows it to you\.$/,
};
for (const [tool, re] of Object.entries(WORDS)) { const l = await lockOf(page, tool); check(`${tool} is locked and names its teacher`, re.test(l ?? ""), l); }
check("the Library stays open", (await lockOf(page, "library")) === null);

// ── 2. The Terrain teacher, beside the door ──
check("nobody is talked to on arrival", (await origin(page)).near === null && !(await page.$("#teacher-sheet")));
await standBy(page, T.terrain);
check("beside the Terrain teacher: they are in reach", !!(await waitFor(async () => (await origin(page)).near === "terrain", 10000)), JSON.stringify(await origin(page)));
if (touch) {
  await waitFor(async () => (await buttonText(page))?.text === "TALK" && /Terrain teacher/.test((await buttonText(page)).aria ?? ""), 8000);
  const b = await buttonText(page);
  check("the button says TALK, and names the teacher for a screen reader", b?.text === "TALK" && /the Terrain teacher/.test(b.aria ?? ""), JSON.stringify(b));
}
check("a teacher does not speak first: no sheet until asked", !(await page.$("#teacher-sheet")));
await sleep(600);
await shot(page, "1-terrain-teacher");
await pressUse(page);
check("talking opens the teacher's sheet", !!(await waitFor(() => page.$("#teacher-sheet"), 10000)));
let st = await page.evaluate(() => { const e = document.querySelector("#teacher-sheet"); return { teacher: e.dataset.teacher, state: e.dataset.state, title: document.querySelector("#teacher-title").textContent, lines: [...e.querySelectorAll(".wellkeeper-line")].map((x) => x.textContent), offer: document.querySelector("#teacher-offer").textContent }; });
check("it is the Terrain teacher's, with their two fixed lines and the offer", st.teacher === "terrain" && st.state === "show" && st.title === "The Terrain teacher" && st.lines.length === 2 && /Plan shapes the land/.test(st.lines[0]) && st.offer === "Shall I show you Plan?", JSON.stringify(st));
check("nothing in it is about money", !/give|gift|donat|\$|pay|buy/i.test(st.lines.join(" ") + st.offer));
await sheetFits(page, "show", ["#teacher-show", "#teacher-later", "#teacher-close"]);
check("no other notice is drawn over the sheet", await page.evaluate(() => { const s = document.querySelector("#teacher-sheet").getBoundingClientRect(); const top = document.elementFromPoint(s.left + s.width / 2, s.top + s.height / 2); return !!top && !!top.closest("#teacher-sheet"); }));
await sleep(400);
await shot(page, "2-sheet-show");
await (await page.$("#teacher-show")).evaluate((e) => e.click());
check("“Show me” opens Plan", !!(await waitFor(async () => (await lockOf(page, "plan")) === null, 15000)), await lockOf(page, "plan"));
let v = await view(page);
check("the ladder holds it: Plan is shown, and nothing else", v.taught === "plan", v.taught);
check("being shown gives no awe and moves no chapter", v.xp === start.xp && v.chapter === start.chapter, `${start.xp} → ${v.xp}, chapter ${v.chapter}`);
await waitFor(async () => (await page.evaluate(() => document.querySelector("#teacher-sheet")?.dataset.state)) === "shown", 8000);
st = await page.evaluate(() => ({ state: document.querySelector("#teacher-sheet")?.dataset.state, offer: document.querySelector("#teacher-offer")?.textContent, show: !!document.querySelector("#teacher-show"), save: !!document.querySelector("#teacher-save") }));
check("the sheet now says where to use it, and offers no second showing", st.state === "shown" && /Plan is open for you\. Step inside a world of your own and open Plan\./.test(st.offer ?? "") && !st.show, JSON.stringify(st));
check("a guest is told Plan needs a saved player, with the button to save", st.save && /needs a saved player/.test((await text(page, "#teacher-sheet")) ?? ""));
check("the teacher's lines are not said again once the tool is open", (await page.evaluate(() => document.querySelectorAll("#teacher-sheet .wellkeeper-line").length)) === 1);
await sheetFits(page, "shown", ["#teacher-save", "#teacher-later", "#teacher-close"]);
await sleep(400);
await shot(page, "3-sheet-shown");
check("the other tools are still locked", WORDS.create.test((await lockOf(page, "create")) ?? "") && WORDS.plant.test((await lockOf(page, "plant")) ?? ""));
await standAt(page, 0, 0, 8);
check("walking away ends the talk", !!(await waitFor(async () => !(await page.$("#teacher-sheet")), 10000)));

// ── 3. A locked tool points to its teacher ──
await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));
await waitFor(async () => (await world(page)) === null, 20000);
await sleep(1500);
await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().setSheet("create", true));
check("a locked Create opens Your journey instead", !!(await waitFor(() => journeyOpen(page), 10000)) && (await sheet(page)) !== "create");
check("it names the Making teacher", WORDS.create.test(((await text(page, "#journey-lock")) ?? "").replace(/^🔒 /, "")), await text(page, "#journey-lock"));
const go = await box(page, "#journey-to-teacher");
check("“Take me to the Making teacher” is on screen and at least 44 px tall", onScreen(go) && go.h >= 44 && /Take me to the Making teacher/.test((await text(page, "#journey-to-teacher")) ?? ""), JSON.stringify(go));
check("the skip is gone: the required set is behind them", !(await page.$("#journey-played-before")));
await sleep(400);
await shot(page, "4-journey-points");
await click(page, "#journey-to-teacher");
check("it puts them inside Origin", !!(await waitFor(async () => (await world(page)) === ORIGIN && !(await journeyOpen(page)), 40000)), `in ${await world(page)}`);
check("…in front of the Making teacher, within reach", !!(await waitFor(async () => (await origin(page)).near === "making", 20000)), JSON.stringify({ ...(await origin(page)), ...(await at(page)) }));
const p = await at(page);
check("…facing them", (T.making.x - p.x) * p.fx + (T.making.z - p.z) * p.fz > 0, JSON.stringify(p));
check("the teacher still waits to be asked", !(await page.$("#teacher-sheet")));
await waitFor(async () => !(await page.evaluate(async () => (await import("/src/systems/TeleportSystem.ts")).useTeleportStore.getState().notice)), 15000);
await sleep(600);
await shot(page, "5-making-teacher");
await pressUse(page);
check("talking opens the Making teacher's sheet", !!(await waitFor(async () => (await page.evaluate(() => document.querySelector("#teacher-sheet")?.dataset.teacher)) === "making", 10000)));
await (await page.$("#teacher-show")).evaluate((e) => e.click());
check("“Show me” opens Create", !!(await waitFor(async () => (await lockOf(page, "create")) === null, 15000)));
await click(page, "#teacher-later");
check("Close closes the sheet", !!(await waitFor(async () => !(await page.$("#teacher-sheet")), 8000)));

// ── 4. A tap on a teacher from a few steps away works too; the last two ──
for (const [id, tool] of [["games", "game"], ["world", "plant"]]) {
  await standBy(page, T[id]);
  await waitFor(async () => (await origin(page)).near === id, 10000);
  await pressUse(page);
  const opened = await waitFor(async () => (await page.evaluate(() => document.querySelector("#teacher-sheet")?.dataset.teacher)) === id, 10000);
  if (opened) await (await page.$("#teacher-show")).evaluate((e) => e.click());
  check(`the ${id} teacher opens ${tool}`, !!opened && !!(await waitFor(async () => (await lockOf(page, tool)) === null, 15000)));
  if (id === "world") { await sleep(400); await shot(page, "6-world-teacher"); }
  await click(page, "#teacher-close");
  await waitFor(async () => !(await page.$("#teacher-sheet")), 8000);
}
v = await view(page);
// (Awe has moved since the start: going out of the door was their first leaving. What a showing pays was read above, at the first one.)
check("all four are shown", v.taught === "create,game,plan,plant", JSON.stringify(v));
check("beside the World teacher it is the teacher, not the door, that is in reach", (await origin(page)).near === "world");

// ── 5. It is kept ──
await page.reload({ waitUntil: "domcontentloaded" });
await ready(page);
await waitFor(async () => !!(await view(page)), 60000);
v = await view(page);
check("after a reload every tool is still open", v?.taught === "create,game,plan,plant" && (await lockOf(page, "create")) === null && (await lockOf(page, "plant")) === null, JSON.stringify(v));
await page.close();

// ── 6. Before the first flight a teacher says: come back ──
const page2 = await openPlayer(await browser.createBrowserContext(), { firstTimer: true });
check("a second first-timer lands in Firstlight", await inFirstlight(page2));
await waitFor(async () => !!(await view(page2)), 30000);
// They have walked, sprinted, jumped and set their block down: leaving is the step in hand, and the
// World teacher stands beside the door they are walking to (Q3)
await page2.evaluate(async (auth) => {
  await fetch(`${auth}/api/player/progress/report`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ skills: ["walk", "sprint", "jump", "place"] }) });
  await (await import("/src/stores/progressStore.ts")).refreshProgress();
}, SYNC);
check("leaving is the step in hand", !!(await waitFor(async () => (await store(page2, "stores/tutorialStore", "useTutorialStore", (s) => s.step)) === "leave", 20000)));
await standBy(page2, T.world);
await waitFor(async () => (await origin(page2)).near === "world", 10000);
if (touch) check("the use button is on screen beside a teacher", !!(await box(page2, "#touch-btn-enter")), JSON.stringify(await buttonText(page2)));
await pressUse(page2);
const early = await waitFor(() => page2.$("#teacher-sheet"), 10000);
const e2 = early ? await page2.evaluate(() => ({ state: document.querySelector("#teacher-sheet").dataset.state, offer: document.querySelector("#teacher-offer").textContent, show: !!document.querySelector("#teacher-show") })) : null;
check("the World teacher says to finish the first flight first, and shows nothing yet", e2?.state === "early" && /Finish your first flight, then come back and I will show you Plant a world\./.test(e2.offer) && !e2.show, JSON.stringify(e2));
check("the tutorial's card steps aside for the sheet", !(await page2.$("#tutorial-card")));
await sleep(400);
await shot(page2, "7-early");
const refused = await page2.evaluate(async (auth) => { const r = await fetch(`${auth}/api/player/progress/taught`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "plant" }) }); return r.status; }, SYNC);
check("the server says the same: not yet (409)", refused === 409, String(refused));
const bad = await page2.evaluate(async (auth) => { const r = await fetch(`${auth}/api/player/progress/taught`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "library" }) }); return r.status; }, SYNC);
check("a tool no teacher shows is refused (400)", bad === 400, String(bad));
if (early) await click(page2, "#teacher-close");
check("the tutorial's card comes back", !!(await waitFor(() => page2.$("#tutorial-card"), 10000)));

const real = errors.filter((e) => !/40[09] .*progress\/taught/.test(e));
check("no page errors and no failed requests", real.length === 0, real.slice(0, 5).join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
