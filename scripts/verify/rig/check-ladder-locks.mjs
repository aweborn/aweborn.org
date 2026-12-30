// Sandbox rig: the one ladder and the locks (Phase 11, slice 2) against the real server and app.
//
// A first-timer stands in a world with every tool locked. A tap on a locked tool opens Your
// journey, which says what unlocks it and offers "I've played before". Walking, sprinting and
// jumping open the Library; the making tools stay locked until the required set is done.
// "I've played before" opens them at once, for no awe, and the server remembers it; signing in
// on another device brings the unlocks back.
//
//   RIG_N=4 scripts/verify/rig/up.sh && RIG_N=4 VP=phone node scripts/verify/rig/check-ladder-locks.mjs
//   VP = phone (default) | small | landscape | desktop
// Screenshots: /tmp/rig<N>/ladder-<size>-<step>.png
//
// Walking is driven with the keyboard at every size (W, Shift, Space): this script is about
// the ladder and the locks, not about the stick.
import { launch, open, sleep, session, savedPlayer, plantWorld, enterWorld, waitFor, api, store, RIG_DIR, WEB } from "./browser.mjs";

const size = process.env.VP ?? "phone";
const touch = size !== "desktop";
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const ready = (page) => waitFor(() => page.$(touch ? ".touch-overlay" : ".canvas-container canvas"), 60000);
const shot = (page, step) => page.screenshot({ path: `${RIG_DIR}/ladder-${size}-${step}.png` });
const view = (page) => store(page, "stores/progressStore", "useProgressStore", (s) => s.view && { chapter: s.view.chapter, name: s.view.chapterName, xp: s.view.xp, requiredDone: s.view.requiredDone, learned: Object.keys(s.view.stats.learned), steps: s.view.steps.map((x) => `${x.id}:${x.have}`) });
const sheet = (page) => store(page, "stores/sheetStore", "useSheetStore", (s) => s.sheet);
const journeyOpen = (page) => page.evaluate(() => !!document.querySelector("#journey-dialog")?.open);
const text = (page, sel) => page.evaluate((sel) => document.querySelector(sel)?.textContent ?? null, sel);
// `h` is the laid-out height: the dialog's opening animation (a 0.97 scale) can still be on when a slow machine measures
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: e.offsetHeight, vw: innerWidth, vh: innerHeight }; }, sel);
const onScreen = (b) => !!b && b.left >= 0 && b.top >= 0 && b.right <= b.vw + 0.5 && b.bottom <= b.vh + 0.5;
const click = (page, sel) => page.evaluate((sel) => document.querySelector(sel).click(), sel);
const locks = (page) => page.evaluate(() => [...document.querySelectorAll(".tool-lock")].filter((e) => e.getClientRects().length > 0).map((e) => e.dataset.tool));
/** Open a tool the way this size does: the dock on a phone, the button at a desk. */
const openTool = (page, tool) => click(page, touch ? (tool === "library" ? "#touch-dock-make" : `#make-tab-${tool}`) : { library: "#library-open", create: "#create-open", plan: "#planner-open" }[tool]);
// The panel turns the game's input off while it is open and back on when the dialog's close event
// arrives, which on a slow machine is a few seconds after it has gone: wait for that before any key
const inputOn = (page) => page.evaluate(async () => (await import("/src/systems/InputManager.ts")).inputManager.isEnabled());
const closeJourney = async (page) => { await click(page, "#journey-close"); await waitFor(async () => !(await journeyOpen(page)) && (await inputOn(page)), 30000); };
/** Hold keys until `done()` (a slow machine draws few frames, so this is by result, not by time). */
async function hold(page, keys, done, ms = 90000) {
  for (const k of keys) await page.keyboard.down(k);
  const ok = await waitFor(done, ms, 500);
  for (const k of keys) await page.keyboard.up(k);
  return ok;
}

const browser = await launch();
// The rig has no web fonts (stand-ins are used); every other failed request counts as an error
const errors = [];
async function openPlayer(ctx, opts) {
  const p = await open(browser, WEB, size, ctx, opts);
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => { if (r.status() >= 400 && !/@fontsource/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  await ready(p);
  await session(p, 40000, 5, opts); // loads the page again if the app gave up on its sign-in (a slow machine)
  await ready(p);
  return p;
}

// A world to stand in, planted by someone who has played before
const host = await openPlayer(await browser.createBrowserContext());
await savedPlayer(host);
const W = await plantWorld(host, "Ladder World");
await host.close();

// ── 1. A first-timer: everything locked ──
const ctx = await browser.createBrowserContext();
const page = await openPlayer(ctx, { firstTimer: true });
await waitFor(() => view(page), 30000);
let v = await view(page);
// (Landing in Firstlight is an entering, which the server sees: "enter" may be learned already. It is not one of the required steps.)
check("a new player starts at chapter 1, First steps, with none of the required steps learned", v?.chapter === 1 && v.name === "First steps" && !v.learned.some((k) => ["walk", "sprint", "jump", "place", "leave", "move"].includes(k)) && !v.requiredDone, JSON.stringify(v));
await enterWorld(page, W);
await sleep(1500);
const marks = await locks(page);
check(touch ? "the dock's Make button carries a lock" : "Library, Create and Plan each carry a lock", touch ? marks.includes("library") : ["library", "create", "plan"].every((t) => marks.includes(t)), marks.join(","));

await openTool(page, "library");
check("a tap on the locked Library opens Your journey, not the Library", await waitFor(() => journeyOpen(page), 8000) && (await sheet(page)) === null);
const lock1 = await text(page, "#journey-lock");
check("it says what unlocks it and what is left", /The Library unlocks when you finish First steps\. Still to do: walk, sprint, jump\./.test(lock1 ?? ""), lock1);
const skipBtn = await box(page, "#journey-played-before");
check("“I’ve played before” is there, on screen, at least 44 px tall", onScreen(skipBtn) && skipBtn.h >= 44, JSON.stringify(skipBtn));
const lockBox = await box(page, "#journey-lock");
check("the lock's words are on screen without scrolling", onScreen(lockBox), JSON.stringify(lockBox));
const sideways = await page.evaluate(() => { const p = document.querySelector(".jr-panel"); return p.scrollWidth - p.clientWidth; });
check("the panel does not scroll sideways", sideways <= 1, `${sideways} px`);
await shot(page, "1-library-locked");
await closeJourney(page);

// ── 2. Walk, sprint, jump: the Library opens ──
const has = (k) => async () => (await view(page))?.learned.includes(k);
check("walking a few metres ticks Walk", !!(await hold(page, ["KeyW"], has("walk"))));
check("sprinting a few metres ticks Sprint", !!(await hold(page, ["KeyW", "ShiftLeft"], has("sprint"))));
let jumped = false;
for (let i = 0; i < 12 && !jumped; i++) {
  // One press per try: a jump counts when the feet leave the ground on the press
  await page.keyboard.down("Space");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  await page.keyboard.up("Space");
  jumped = !!(await waitFor(has("jump"), 9000, 500));
}
check("a jump ticks Jump", jumped);
v = await waitFor(async () => { const x = await view(page); return x?.chapter === 2 ? x : null; }, 15000);
check("First steps is done: chapter 2, Builder", v?.chapter === 2 && v.name === "Builder", JSON.stringify(await view(page)));
await sleep(6500); // the chapter's toast
await openTool(page, "library");
check("the Library opens now", !!(await waitFor(async () => (await sheet(page)) === "library", 8000)) && !(await journeyOpen(page)));
await sleep(600);
await shot(page, "2-library-open");

// ── 3. The making tools are still locked ──
if (!touch) await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().close());
await sleep(400);
await openTool(page, "create");
check("a tap on Create opens Your journey instead", await waitFor(() => journeyOpen(page), 8000) && (await sheet(page)) !== "create");
const lock2 = await text(page, "#journey-lock");
check("it says Create unlocks with First flight, and lists what is left", /Create unlocks when you finish First flight\. Still to do: place something, leave a world, fly\./.test(lock2 ?? ""), lock2);
await shot(page, "3-create-locked");

// ── 4. "I've played before" ──
const aweBefore = (await view(page)).xp;
await click(page, "#journey-played-before");
check("“I’ve played before” closes the panel and opens the tool that was asked for", !!(await waitFor(async () => (await sheet(page)) === "create" && !(await journeyOpen(page)), 15000)), `sheet: ${await sheet(page)}`);
v = await view(page);
check("the required set is done: chapter 5, Maker", v.chapter === 5 && v.requiredDone, JSON.stringify(v));
check("skipping gives no awe", v.xp === aweBefore, `${aweBefore} → ${v.xp}`);
await sleep(600);
check("no lock is left on Create or the Library", !(await locks(page)).some((t) => t === "create" || t === "library"), (await locks(page)).join(","));
// Someone who has played before has used the making tools: all four count as shown, and none waits for its teacher
// (Alex, 2026-12-29; check-teachers.mjs is the player who walked the steps and meets the teachers)
const stillLocked = await page.evaluate(async () => { const m = await import("/src/stores/progressStore.ts"); return ["plant", "plan", "create", "game"].filter((t) => m.toolLockNow(t)); });
check("no making tool waits for its teacher after “I’ve played before”", stillLocked.length === 0, stillLocked.join(","));
await shot(page, "4-create-open");
await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().close());
await page.evaluate(async () => (await import("/src/stores/progressStore.ts")).useProgressStore.getState().setOpen(true));
await waitFor(() => journeyOpen(page), 8000);
check("Your journey no longer offers the skip", !(await page.$("#journey-played-before")));
await sleep(400);
await shot(page, "5-journey-after");
await closeJourney(page);

// ── 5. The server remembers; signing in elsewhere brings it back ──
const email = `ladder-${Date.now()}@rig.test`;
const signIn = (p) => p.evaluate(async (email) => { const m = await import("/src/lib/player.ts"); const sent = await m.sendEmailCode(email); return sent.ok ? m.verifyEmailCode(email, "123456") : sent; }, email);
check("the player saves (an e-mail code)", (await signIn(page)).ok === true);
await page.reload({ waitUntil: "domcontentloaded" });
await ready(page);
v = await waitFor(() => view(page), 40000);
check("after a reload they are still at chapter 5", v?.chapter === 5, JSON.stringify(v));

const other = await openPlayer(await browser.createBrowserContext(), { firstTimer: true });
v = await waitFor(() => view(other), 30000);
check("another device starts locked, as a new guest", v?.chapter === 1, JSON.stringify(v));
check("it signs in to the same player", (await signIn(other)).ok === true);
await other.reload({ waitUntil: "domcontentloaded" });
await ready(other);
v = await waitFor(async () => { const x = await view(other); return x?.chapter === 5 ? x : null; }, 40000);
check("signing in restores the unlocks: chapter 5 without doing anything", v?.chapter === 5 && v.requiredDone, JSON.stringify(await view(other)));

check("no page errors and no failed requests", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
await browser.close();
process.exit(failed ? 1 : 0);
