// Sandbox rig: Firstlight, the required tutorial (Phase 11, slice 3), against the real server and app.
//
// A first-timer taps a card for somebody's world and lands in Firstlight instead, alone, with
// one control on screen. They walk to a light, sprint to the next, jump, walk through the gate,
// place a block on their own plot (Origin's record is not touched), go out through the door and
// fly, with the pointer on the world their card was for. Then the tutorial is over: the card
// is gone, the tools are open, the session's record says how far they got, and their next
// card opens its own world. A second first-timer taps "I've played before" instead.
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
const view = (page) => store(page, "stores/progressStore", "useProgressStore", (s) => s.view && { chapter: s.view.chapter, xp: s.view.xp, requiredDone: s.view.requiredDone, learned: Object.keys(s.view.stats.learned) });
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
  const skip = await box(page, label === "done" ? "#tutorial-close" : "#tutorial-skip");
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
  const link = /\/w\/([0-9a-f-]+)/.exec(url)?.[1];
  for (let i = 0; link && i < 3; i++) {
    const kept = await waitFor(() => p.evaluate(async (id) => (await import("/src/lib/lastCard.ts")).useLastCard.getState().card?.id === id, link), 15000);
    if (kept) break;
    console.log("the card's link was lost to a second load of the page; opening it again");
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

// ── 1. A first-timer taps that world's card: they land in Firstlight ──
const ctx = await browser.createBrowserContext();
const page = await openPlayer(`${WEB}w/${W}`, ctx, { firstTimer: true });
check("the card lands a first-timer inside Origin, not in the card's world", !!(await waitFor(async () => (await world(page)) === ORIGIN, 40000)), `in ${await world(page)}`);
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
check("the card portal is sealed until they have flown", /Sealed until you have flown/.test(await pageText(page)));

// ── 4. Out through the door, and fly ──
await walkTo(page, 10, p.y, 13.75, 8); // up the street
await walkTo(page, 1.2, p.y, 15, 8);
await sleep(1500);
await shot(page, "6-door");
if (touch) check("at the door the button says LEAVE", !!(await waitFor(() => page.evaluate(() => document.querySelector("#touch-btn-enter")?.textContent === "LEAVE"), 8000)));
await press(page, "#touch-btn-enter", "KeyC");
check("the door leads out to space", !!(await waitFor(async () => (await world(page)) === null, 20000)), `in ${await world(page)}`);
check("leaving ticks Leave, and the card says fly", !!(await waitFor(has("leave"), 15000, 500)) && !!(await stepIs(page, "fly")), JSON.stringify(await tut(page)));
const locked = await waitFor(() => page.evaluate(async (W) => (await import("/src/systems/WarpSystem.ts")).warpSystem.getState().lockedTarget?.id === W, W), 30000);
check("the pointer is on the world the card was for", !!locked);
await waitFor(() => card(page), 20000);
await cardFits(page, "fly");
await sleep(400);
await shot(page, "7-fly");
check("flying ticks Fly", !!(await hold(page, ["KeyW"], has("move"))));
let v = await waitFor(async () => { const x = await view(page); return x?.requiredDone ? x : null; }, 20000);
check("the required set is done: chapter 5", v?.chapter === 5 && v.requiredDone, JSON.stringify(await view(page)));
// The goodbye: said once, with the way to the card's world however far it is
const bye = await waitFor(async () => { const c = await card(page); return c?.step === "done" ? c : null; }, 20000);
check("the card says goodbye and offers the card's world", /You can fly/.test(bye?.text ?? "") && /Take me to Card World/.test(bye?.text ?? "") && !!(await page.$("#tutorial-go")), JSON.stringify(bye));
await cardFits(page, "done");
const go = await laidOut(page, "#tutorial-go");
check("“Take me to …” is at least 44 px tall", go?.h >= 44, JSON.stringify(go));
await sleep(400);
await shot(page, "8-done");
await click(page, "#tutorial-go");
check("it opens the card's world", !!(await waitFor(async () => (await world(page)) === W, 60000)), `in ${await world(page)}`);
check("and the card is gone", !(await card(page)));

// ── 5. What is left behind, and the next card ──
const me = await page.evaluate(async () => (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId);
await page.close({ runBeforeUnload: true }); // the page's last report goes out as it is hidden
await sleep(2500);
const db = new DatabaseSync(process.env.DB_PATH ?? `${RIG_DIR}/universe.db`, { readOnly: true });
const row = db.prepare("SELECT MAX(tut_step) AS step, MAX(worlds) AS worlds FROM play_sessions WHERE player_id = ?").get(me);
db.close();
check("the session's record says they got to the end (8)", row?.step === 8, JSON.stringify(row));
check("and counts one world gone into, the card's: Firstlight is not one", row?.worlds === 1, JSON.stringify(row));

const again = await openPlayer(`${WEB}w/${W}`, ctx, { firstTimer: true });
check("their next tap on the same card opens the card's world", !!(await waitFor(async () => (await world(again)) === W, 60000)), `in ${await world(again)}`);
check("with no tutorial card", !(await card(again)));
await again.close();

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
