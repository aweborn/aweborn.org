// Sandbox rig: Firstlight, the required tutorial (Phase 11, slice 3), against the real server and app.
//
// A first-timer opens Origin's card and lands in Firstlight, alone, with one control on screen.
// They walk to a light, sprint to the next, jump, walk through the gate, place a block on their
// own plot (Origin's record is not touched), go out through the door and fly. Then the tutorial
// is over: the card is gone, the tools are open, the session's record says how far they got.
//
// Since 2026-12-31 (Q1 taken back) **a card for somebody's world opens that world for a
// first-timer too**. A second first-timer taps one: they land inside it on the first tap, the
// first three steps are prompted there with every control on screen, the leash holds them around
// that world, then the card says Firstlight teaches the rest ("Stay here" puts it away), and
// "Take me to Origin" in Your journey lands them in Firstlight at their step. The card portal
// there is open to them and leads back. Then: Go to Origin from the World Index and from More,
// and a third first-timer, with no card, who taps "I've played before".
//
//   RIG_N=4 scripts/verify/rig/up.sh && RIG_N=4 VP=phone node scripts/verify/rig/check-firstlight.mjs
//   VP = phone (default) | small | landscape | desktop
// Screenshots: /tmp/rig<N>/firstlight-<size>-<step>.png
//
// Walking is driven with the keyboard at every size (W, Shift, Space) and the longer walks by
// moving the player (`walkTo`): this script is about the steps, not about the stick.
import { DatabaseSync } from "node:sqlite";
import { launch, open, sleep, session, savedPlayer, plantWorld, waitFor, walkTo, store, RIG_DIR, WEB } from "./browser.mjs";

const size = process.env.VP ?? "phone";
const touch = size !== "desktop";
const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7"; // shared/crdt-schema.ts → ORIGIN_WORLD_ID
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const ready = (page) => waitFor(() => page.$(touch ? ".touch-overlay" : ".canvas-container canvas"), 60000);
const shot = (page, step) => page.screenshot({ path: `${RIG_DIR}/firstlight-${size}-${step}.png` });
const view = (page) => store(page, "stores/progressStore", "useProgressStore", (s) => s.view && { chapter: s.view.chapter, xp: s.view.xp, requiredDone: s.view.requiredDone, learned: Object.keys(s.view.stats.learned), visits: s.view.stats.visits, newcomer: s.view.newcomer });
const tut = (page) => store(page, "stores/tutorialStore", "useTutorialStore", (s) => ({ step: s.step, plot: s.plot, practice: s.practice.length }));
const world = (page) => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId);
const sheet = (page) => store(page, "stores/sheetStore", "useSheetStore", (s) => s.sheet);
const at = (page) => page.evaluate(async () => { const s = (await import("/src/systems/InteriorController.ts")).interiorController.state; return { x: s.x, y: s.y, z: s.z }; });
const objects = (page) => store(page, "stores/worldStore", "useWorldStore", (s) => s.objects.size);
const card = (page) => page.evaluate(() => { const e = document.querySelector("#tutorial-card"); return e ? { step: e.dataset.step, text: e.textContent } : null; });
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; }, sel);
const onScreen = (b) => !!b && b.left >= 0 && b.top >= 0 && b.right <= b.vw + 0.5 && b.bottom <= b.vh + 0.5;
const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const click = (page, sel) => page.evaluate((sel) => document.querySelector(sel).click(), sel);
const pageText = (page) => page.evaluate(() => document.body.textContent); // a label behind the camera is in the page but not drawn
/** Use a control the way this size does: a tap on its button, or its key held until a frame has seen it (a slow machine draws few). */
async function press(page, sel, key) {
  if (touch) return (await page.$(sel)).tap();
  await page.keyboard.down(key);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  await page.keyboard.up(key);
}
/** The laid-out size (a button's press and appear animations scale it for a moment). */
const laidOut = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e && e.getClientRects().length ? { w: e.offsetWidth, h: e.offsetHeight } : null; }, sel);
/** Which of the touch layer's controls are drawn. */
const CONTROLS = { move: "#touch-stick-left", jump: "#touch-btn-brake", look: "#touch-stick-right", dock: ".touch-dock", use: "#touch-btn-enter", grab: "#touch-btn-grab" };
const shown = async (page) => { const out = []; for (const [k, sel] of Object.entries(CONTROLS)) if (await box(page, sel)) out.push(k); return out.join(","); };
async function hold(page, keys, done, ms = 90000) {
  for (const k of keys) await page.keyboard.down(k);
  const ok = await waitFor(done, ms, 500);
  for (const k of keys) await page.keyboard.up(k);
  return ok;
}
const stepIs = (page, step, ms = 20000) => waitFor(async () => (await tut(page)).step === step, ms);
/** The card on this screen: inside it, big enough to tap, clear of the controls that are drawn. */
async function cardFits(page, label) {
  await waitFor(() => box(page, "#tutorial-card"), 20000); // it steps aside for a level or chapter toast (five seconds)
  const c = await box(page, "#tutorial-card");
  const skip = await box(page, label === "done" ? "#tutorial-close" : label === "the rest" ? "#tutorial-stay" : "#tutorial-skip");
  check(`${label}: the card is on screen`, onScreen(c), JSON.stringify(c));
  check(`${label}: its second button is on screen and at least 44 px tall`, onScreen(skip) && skip.h >= 44, JSON.stringify(skip));
  const hits = [];
  for (const [k, sel] of Object.entries({ ...CONTROLS, place: "#touch-btn-place", chips: ".hud-top-left", chipsRight: ".hud-top-right", radar: "#radar", target: "#hud-target-chip", thrust: "#touch-btn-thrust", held: "#held-item-bar" })) if (overlap(c, await box(page, sel))) hits.push(k);
  check(`${label}: the card covers no control`, hits.length === 0, hits.join(","));
  const font = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".tutorial-card__line") ?? document.querySelector(".tutorial-card__title")).fontSize));
  check(`${label}: its words are 14 px or more`, font >= 14, `${font} px`);
  if (c) check(`${label}: the card takes under a quarter of the screen`, (c.w * c.h) / (c.vw * c.vh) < 0.25, `${Math.round((100 * c.w * c.h) / (c.vw * c.vh))}%`);
}

const browser = await launch();
const errors = [];
async function openPlayer(url, ctx, opts) {
  const p = await open(browser, url, size, ctx, opts);
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => { if (r.status() >= 400 && !/@fontsource/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  await ready(p);
  await session(p, 40000, 5, opts);
  await ready(p);
  // `session` loads the page again when sign-in ran past the app's limit on this machine. The address bar is back
  // to / by then, so the card's link is gone with it: open the link again, now that the browser has its player.
  // (Origin's own card is never kept as the last card, and with or without it a first-timer starts in Firstlight)
  const link = [/\/w\/([0-9a-f-]+)/.exec(url)?.[1]].find((id) => id !== ORIGIN);
  for (let i = 0; link && i < 3; i++) {
    const kept = await waitFor(() => p.evaluate(async (id) => (await import("/src/lib/lastCard.ts")).useLastCard.getState().card?.id === id, link), 15000);
    if (kept) break;
    console.log("the card's link was lost to a second load of the page; opening it again");
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await ready(p);
    await session(p, 40000, 5, opts);
  }
  // A world's card opens that world (2026-12-31). When `session` had to load the page again, that second load had
  // no card and the app rightly started a first-timer in Firstlight: open the card again, as a second tap would
  for (let i = 0; link && i < 3; i++) {
    if (await waitFor(async () => (await world(p)) === link, 30000)) break;
    console.log("the card's world was lost to a second load of the page; opening the card again");
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await ready(p);
    await session(p, 40000, 5, opts);
  }
  return p;
}

// Somebody's world, for the card
const host = await openPlayer(WEB, await browser.createBrowserContext());
await savedPlayer(host);
const W = await plantWorld(host, "Card World", { x: 120, y: 0, z: 90 });
check("someone who has played before opens the game in space, with no tutorial card", (await world(host)) === null && !(await card(host)));
await host.close();

// ── 1. A first-timer opens Origin's card: they land in Firstlight ──
const ctx = await browser.createBrowserContext();
const page = await openPlayer(`${WEB}w/${ORIGIN}`, ctx, { firstTimer: true });
check("Origin's card lands a first-timer inside Origin", !!(await waitFor(async () => (await world(page)) === ORIGIN, 40000)), `in ${await world(page)}`);
await waitFor(async () => (await tut(page)).step === "walk" && (await at(page)).x > 10, 30000);
let p = await at(page);
check("at Firstlight's start, at the foot of the lane", Math.abs(p.x - 16) < 1.5 && p.z > -18.5 && p.z < -15.5, JSON.stringify(p));
await waitFor(() => card(page), 30000); // the arrival notice steps aside first
let c = await card(page);
check("the card says step 1 of 7: walk to the light", c?.step === "walk" && /1 \/ 7/.test(c.text) && /Walk to the light/.test(c.text), JSON.stringify(c));
check(touch ? "its line is for a thumb" : "its line names the key", touch ? /stick/.test(c?.text ?? "") : /Hold W/.test(c?.text ?? ""), c?.text);
if (touch) check("only the move stick is on screen", (await shown(page)) === "move", await shown(page));
await cardFits(page, "walk");
const before = await objects(page);
await sleep(500);
await shot(page, "1-walk");

// ── 2. Walk, sprint, jump ──
const has = (k) => async () => (await view(page))?.learned.includes(k);
check("walking ticks Walk", !!(await hold(page, ["KeyW"], has("walk"))));
check("the card moves on to sprinting by itself", !!(await stepIs(page, "sprint")), JSON.stringify(await card(page)));
if (touch) check("still only the move stick", (await shown(page)) === "move", await shown(page));
check("sprinting ticks Sprint", !!(await hold(page, ["KeyW", "ShiftLeft"], has("sprint"))));
check("the card moves on to jumping", !!(await stepIs(page, "jump")));
if (touch) check("JUMP has joined the stick, and nothing else", (await shown(page)) === "move,jump", await shown(page));
await cardFits(page, "jump");
await shot(page, "2-jump");
let jumped = false;
for (let i = 0; i < 12 && !jumped; i++) {
  await page.keyboard.down("Space");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  await page.keyboard.up("Space");
  jumped = !!(await waitFor(has("jump"), 9000, 500));
}
check("a jump ticks Jump", jumped);
p = await at(page);
if (p.z < 6) {
  check("still in the lane, the card points at the gate", !!(await stepIs(page, "village")), JSON.stringify(await tut(page)));
  if (touch) check("looking around has joined", (await shown(page)) === "move,jump,look", await shown(page));
  await shot(page, "3-gate");
}

// ── 3. Through the gate, a block on their own plot ──
p = await waitFor(async () => { const a = await at(page); return a.y === p.y || (await page.evaluate(async () => (await import("/src/systems/InteriorController.ts")).interiorController.state.grounded)) ? a : null; }, 10000) ?? p; // back on the ground
await walkTo(page, 16, p.y, 9, 8);
check("past the gate the step is the block", !!(await stepIs(page, "place")), JSON.stringify(await tut(page)));
let t = await tut(page);
check("the player has a plot of their own", !!t.plot, JSON.stringify(t.plot));
if (touch) check("the dock has joined (Make is in it); the use button has not", /dock/.test(await shown(page)) && !/use/.test(await shown(page)), await shown(page));
await cardFits(page, "place");
await walkTo(page, t.plot.x, p.y, t.plot.z, 8);
await sleep(6500); // the chapter's toast (First steps is done)
await click(page, touch ? "#touch-dock-make" : "#library-open");
check("the Library opens inside Origin for this step", !!(await waitFor(async () => (await sheet(page)) === "library", 10000)), `sheet: ${await sheet(page)}`);
await sleep(600);
await shot(page, "4-library");
await click(page, "#library-tab-blocks");
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll("#library-blocks .library-block")].at(-1).click());
await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().close());
await sleep(500);
if (touch) {
  const place = await laidOut(page, "#touch-btn-place");
  check("PLACE is on screen with a block in hand, at least 44 px", onScreen(await box(page, "#touch-btn-place")) && place?.h >= 44 && place.w >= 44, JSON.stringify(place));
}
await press(page, "#touch-btn-place", "KeyV");
check("the block is set down on the plot", !!(await waitFor(async () => (await tut(page)).practice === 1, 10000)), JSON.stringify(await tut(page)));
check("placing ticks Place", !!(await waitFor(has("place"), 15000, 500)));
check("Origin's own record has nothing new in it", (await objects(page)) === before, `${before} → ${await objects(page)}`);
check("the card moves on to the door", !!(await stepIs(page, "leave")));
if (touch) check("every control is on screen now", /move,jump,look,dock,use/.test(await shown(page)), await shown(page));
await cardFits(page, "leave");
await sleep(400);
await shot(page, "5-placed");
check("nothing in Origin says “sealed” any more", !/Sealed until you have flown/.test(await pageText(page)));
// Going inside Origin is a visit like any other (Alex, 2026-12-31), and the arrow to a first world still knows them
let seen = await waitFor(async () => { const x = await view(page); return x?.visits === 1 ? x : null; }, 30000, 1000);
check("being inside Origin counts as a visit", seen?.visits === 1, JSON.stringify(await view(page)));
check("…and they are still a newcomer for the arrow to a first world", seen?.newcomer === true, JSON.stringify(seen));

// ── 4. Out through the door, and fly ──
await walkTo(page, 10, p.y, 13.75, 8); // up the street
await walkTo(page, 1.2, p.y, 15, 8);
await sleep(1500);
await shot(page, "6-door");
if (touch) check("at the door the button says LEAVE", !!(await waitFor(() => page.evaluate(() => document.querySelector("#touch-btn-enter")?.textContent === "LEAVE"), 8000)));
await press(page, "#touch-btn-enter", "KeyC");
check("the door leads out to space", !!(await waitFor(async () => (await world(page)) === null, 20000)), `in ${await world(page)}`);
check("leaving ticks Leave, and the card says fly", !!(await waitFor(has("leave"), 15000, 500)) && !!(await stepIs(page, "fly")), JSON.stringify(await tut(page)));
// The arrow to a first world: not Origin, which they have just left (it needs a world inside the leash; the rig's is 150 u out)
const lock = await waitFor(() => page.evaluate(async () => { const w = (await import("/src/systems/TargetLock.ts")).targetLock.getState(); return w.lockedTarget ? { id: w.lockedTarget.id, newcomer: w.newcomer } : null; }), 30000);
const cradle = await page.evaluate(async () => (await import("/src/systems/leash.ts")).leashRadius());
if (cradle !== null && cradle >= 151) check("out of the door the lock is on a world, not on Origin behind them", lock?.id === W && lock.newcomer === true, JSON.stringify(lock));
else console.log(`note: the rig's Frontier (${cradle} u) does not reach the planted world; the lock is ${JSON.stringify(lock)}`);
check("the app still treats them as a newcomer after a visit to Origin", lock?.newcomer === true, JSON.stringify(lock));
await waitFor(() => card(page), 20000);
await cardFits(page, "fly");
await sleep(400);
await shot(page, "7-fly");
check("flying ticks Fly", !!(await hold(page, ["KeyW"], has("move"))));
let v = await waitFor(async () => { const x = await view(page); return x?.requiredDone ? x : null; }, 20000);
check("the required set is done: chapter 5", v?.chapter === 5 && v.requiredDone, JSON.stringify(await view(page)));
// The goodbye: said once
const bye = await waitFor(async () => { const c = await card(page); return c?.step === "done" ? c : null; }, 20000);
check("the card says goodbye: follow the arrow, and no “Take me to …”", /You can fly/.test(bye?.text ?? "") && /Follow the arrow/.test(bye?.text ?? "") && !(await page.$("#tutorial-go")), JSON.stringify(bye));
await cardFits(page, "done");
await sleep(400);
await shot(page, "8-done");
await click(page, "#tutorial-close");
check("and the card is gone", !!(await waitFor(async () => !(await card(page)), 10000)));

// ── 5. What is left behind, and the next card ──
const me = await page.evaluate(async () => (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId);
await page.close({ runBeforeUnload: true }); // the page's last report goes out as it is hidden
await sleep(2500);
const db = new DatabaseSync(process.env.DB_PATH ?? `${RIG_DIR}/universe.db`, { readOnly: true });
const row = db.prepare("SELECT MAX(tut_step) AS step, MAX(worlds) AS worlds FROM play_sessions WHERE player_id = ?").get(me);
db.close();
check("the session's record says they got to the end (8)", row?.step === 8, JSON.stringify(row));
check("and counts one world gone into: Origin, like any other", row?.worlds === 1, JSON.stringify(row));

// ── 5b. The way back to Origin that is always there ──
const again = await openPlayer(`${WEB}w/${W}`, ctx, { firstTimer: true });
check("a card opens its world", !!(await waitFor(async () => (await world(again)) === W, 60000)), `in ${await world(again)}`);
check("with no tutorial card", !(await card(again)));
if (touch) {
  await waitFor(() => again.$("#touch-dock-more"), 40000); // the dock comes with the world's inside
  await click(again, "#touch-dock-more");
  await waitFor(() => again.$("#more-origin"), 10000);
  const row = await box(again, "#more-origin");
  check("••• More has “Go to Origin”, at least 44 px tall", !!row && row.h >= 44 && row.left >= 0 && row.right <= row.vw + 0.5, JSON.stringify(row));
  await click(again, "#more-close");
}
await again.evaluate(async () => (await import("/src/stores/worldIndexStore.ts")).useWorldIndexStore.getState().setOpen(true));
await waitFor(() => box(again, "#wi-origin"), 10000);
await sleep(600);
const wi = await box(again, "#wi-origin");
const wiSize = await laidOut(again, "#wi-origin"); // the panel scales a little while it opens
check("the World Index has “Go to Origin”, on screen and at least 44 px tall", onScreen(wi) && wiSize?.h >= 44, JSON.stringify({ wi, wiSize }));
const wiClose = await box(again, "#world-index-dialog .pa-close");
check("…clear of the panel's close button", !overlap(wi, wiClose), JSON.stringify({ wi, wiClose }));
await shot(again, "10-index");
await click(again, "#wi-origin");
check("it lands someone who has finished the first steps inside Origin", !!(await waitFor(async () => (await world(again)) === ORIGIN, 60000)), `in ${await world(again)}`);
p = await waitFor(async () => { const a = await at(again); return Math.abs(a.x) < 4 && a.z > 5 && a.z < 11 ? a : null; }, 20000);
check("…at the well, where a returning player's Origin card lands", !!p, JSON.stringify(await at(again)));
await again.evaluate(async () => (await import("/src/stores/worldIndexStore.ts")).useWorldIndexStore.getState().setOpen(true));
await sleep(800);
check("inside Origin the World Index does not offer it", !(await box(again, "#wi-origin")));
await again.close();

// ── 5c. A first-timer taps the world's card: it opens that world (Q1 taken back, 2026-12-31) ──
const cctx = await browser.createBrowserContext();
const cp = await openPlayer(`${WEB}w/${W}`, cctx, { firstTimer: true });
check("a first-timer's card lands them inside the card's world, not in Origin", !!(await waitFor(async () => (await world(cp)) === W, 60000)), `in ${await world(cp)}`);
await waitFor(async () => (await tut(cp)).step === "walk", 40000);
await waitFor(() => card(cp), 30000);
c = await card(cp);
check("the card prompts the first step there, in words that need no light", c?.step === "walk" && /1 \/ 7/.test(c.text) && /Walk around/.test(c.text) && !/light/.test(c.text), JSON.stringify(c));
if (touch) check("every control is on screen in the card's world", /move,jump,look,dock/.test(await shown(cp)), await shown(cp));
await cardFits(cp, "walk, in the card's world");
await sleep(400);
await shot(cp, "11-card-world");
const hasC = (k) => async () => (await view(cp))?.learned.includes(k);
check("walking there ticks Walk", !!(await hold(cp, ["KeyW"], hasC("walk"))));
check("sprinting there ticks Sprint", !!(await hold(cp, ["KeyW", "ShiftLeft"], hasC("sprint"))));
let jumpedC = false;
for (let i = 0; i < 12 && !jumpedC; i++) {
  await cp.keyboard.down("Space");
  await cp.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  await cp.keyboard.up("Space");
  jumpedC = !!(await waitFor(hasC("jump"), 9000, 500));
}
check("a jump there ticks Jump", jumpedC);
const rest = await waitFor(async () => { const c = await card(cp); return c && /Firstlight teaches the rest/.test(c.text) ? c : null; }, 30000);
check("then the card says Firstlight teaches the rest, and offers Origin", !!rest && /Take me to Origin/.test(rest.text) && /Stay here/.test(rest.text), JSON.stringify(await card(cp)));
await cardFits(cp, "the rest");
const toOrigin = await laidOut(cp, "#tutorial-origin");
check("“Take me to Origin” is at least 44 px tall", toOrigin?.h >= 44, JSON.stringify(toOrigin));
await sleep(400);
await shot(cp, "12-the-rest");
check("nothing has moved them: still in the card's world", (await world(cp)) === W);
// The leash holds them around the card's world (150 u out in the rig: beyond Origin's leash only if the Frontier is small)
const leash = await cp.evaluate(async () => {
  const { leashNow, leashRadius } = await import("/src/systems/leash.ts");
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const p = f.position;
  return { origin: leashRadius(), here: leashNow({ x: p.x, y: p.y, z: p.z }), far: leashNow({ x: 5000, y: 0, z: 0 }), at: { x: p.x, y: p.y, z: p.z } };
});
check("a first-timer is on a leash", leash.origin !== null, JSON.stringify(leash));
// (the server may have moved the planted world a little from where it was asked for: read where it is)
const wAt = await cp.evaluate(async (W) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(W)?.resolvedPosition ?? null, W);
const wFar = wAt ? Math.hypot(wAt.x, wAt.y, wAt.z) : 0;
if (leash.origin !== null && wFar > leash.origin) check("…held around the card's world, not around Origin", !!leash.here.center && Math.hypot(leash.here.center.x - wAt.x, leash.here.center.y - wAt.y, leash.here.center.z - wAt.z) < 0.01 && leash.here.radius === 150, JSON.stringify({ leash, wAt }));
else console.log(`note: the card's world (${wFar.toFixed(0)} u out) is inside the rig's Frontier (${leash.origin} u), so the leash stays Origin's there: ${JSON.stringify(leash.here)}`);
check("…and a slip past Origin's edge would be eased back to Origin, not to the card's world", (await cp.evaluate(async (r) => (await import("/src/systems/leash.ts")).leashNow({ x: -(r + 5), y: 0, z: 0 }).center, leash.origin)) === null);
await click(cp, "#tutorial-stay");
check("“Stay here” puts the card away", !!(await waitFor(async () => !(await card(cp)), 10000)));
// A locked tool says where the rest is taught and offers the way
await cp.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().setSheet("create", true));
await waitFor(() => box(cp, "#journey-to-origin"), 15000);
await sleep(600);
const jo = await box(cp, "#journey-to-origin");
const joSize = await laidOut(cp, "#journey-to-origin");
check("a locked tool opens Your journey with “Take me to Origin”, on screen and at least 44 px tall", onScreen(jo) && joSize?.h >= 44, JSON.stringify({ jo, joSize }));
check("…beside what unlocks it and where it is taught", /Create unlocks when you finish First flight/.test(await cp.evaluate(() => document.querySelector("#journey-lock")?.textContent ?? "")) && /Firstlight, the village inside Origin/.test(await cp.evaluate(() => document.querySelector("#journey-dialog")?.textContent ?? "")));
await shot(cp, "13-journey");
await click(cp, "#journey-to-origin");
check("it lands them in Firstlight", !!(await waitFor(async () => (await world(cp)) === ORIGIN, 60000)), `in ${await world(cp)}`);
p = await waitFor(async () => { const a = await at(cp); return a.x > 10 && a.z > 7 ? a : null; }, 20000);
check("…inside the gate, where their next step (the block) is", !!p && (await tut(cp)).step === "place", `${JSON.stringify(await at(cp))} ${JSON.stringify(await tut(cp))}`);
check("the card names the step again", !!(await waitFor(async () => (await card(cp))?.step === "place", 90000)), JSON.stringify(await card(cp))); // after the arrival notice and Your journey's closing, which is slow here
// The card portal is open to a first-timer now, and leads back to the world they tapped
await walkTo(cp, -4.2, (await at(cp)).y, -1.8, 8);
await sleep(1500);
check("the card portal names the world they tapped and is not sealed", /Card World/.test(await pageText(cp)) && !/Sealed/.test(await pageText(cp)));
if (touch) {
  await waitFor(() => box(cp, "#touch-btn-enter"), 10000);
  const enter = await laidOut(cp, "#touch-btn-enter");
  check("beside it the ENTER button is on screen at the block step (the tutorial hides it elsewhere until the door)", (await cp.evaluate(() => document.querySelector("#touch-btn-enter")?.textContent)) === "ENTER" && onScreen(await box(cp, "#touch-btn-enter")) && enter?.h >= 44, JSON.stringify(enter));
}
await press(cp, "#touch-btn-enter", "KeyC");
check("it leads a first-timer back into the card's world", !!(await waitFor(async () => (await world(cp)) === W, 60000)), `in ${await world(cp)}`);
const meC = await cp.evaluate(async () => (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId);
await cp.close({ runBeforeUnload: true });
await sleep(2500);
const db2 = new DatabaseSync(process.env.DB_PATH ?? `${RIG_DIR}/universe.db`, { readOnly: true });
const rowC = db2.prepare("SELECT MAX(worlds) AS worlds FROM play_sessions WHERE player_id = ?").get(meC);
db2.close();
check("their session counts three worlds gone into: the card's, Origin, the card's again", rowC?.worlds === 3, JSON.stringify(rowC));

// ── 6. Someone who has played before says so ──
const other = await openPlayer(WEB, await browser.createBrowserContext(), { firstTimer: true });
const landed = await waitFor(async () => (await world(other)) === ORIGIN && (await tut(other)).step === "walk", 60000);
if (!landed) {
  // The ladder did not answer in time on this machine: the app leaves them in space, and the card offers the way
  console.log("note: this page's ladder came too late to land it; taking the card's way back to Firstlight");
  await waitFor(() => other.$("#tutorial-back"), 30000);
  await click(other, "#tutorial-back");
}
check("with no card at all, a first-timer still starts in Firstlight", !!(await waitFor(async () => (await world(other)) === ORIGIN && (await tut(other)).step === "walk", 40000)), `${await world(other)} ${JSON.stringify(await tut(other))}`);
await waitFor(() => card(other), 30000);
// Awe for arriving (a first sighting) can still be on its way: let it settle before reading it
let xp = -1;
await waitFor(async () => { const now = (await view(other)).xp; const same = now === xp; xp = now; return same; }, 40000, 5000);
await click(other, "#tutorial-skip");
v = await waitFor(async () => { const x = await view(other); return x?.requiredDone ? x : null; }, 20000);
check("“I’ve played before” ends the tutorial: chapter 5, no awe for it", v?.chapter === 5 && v.xp === xp, JSON.stringify(await view(other)));
check("the card goes", !!(await waitFor(async () => !(await card(other)), 10000)));
if (touch) check("and every control is back", /move,jump,look,dock,use/.test(await shown(other)), await shown(other));
await sleep(400);
await shot(other, "9-skipped");

check("no page errors and no failed requests", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
await browser.close();
process.exit(failed ? 1 : 0);
