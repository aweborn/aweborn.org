// A player who opens the game with no card starts where they left off, also with the
// required set not done (Alex, 2026-12-31). Firstlight is for Origin's card and for someone
// with nowhere to return to. Three first-timers, each in a browser of their own, phone size:
//  A. opens the game for the first time, no card: Firstlight, at the first step. They walk
//     to another spot in the village, close the tab and come back: they stand at that spot,
//     not at the step's starting place.
//  B. taps the card of a world far beyond the Frontier (a card puts a first-timer in its own
//     world since 2026-12-31), leaves by the door and closes the tab out there, the first
//     steps not done. They come back with no card: they are out there, not in Firstlight; the
//     leash holds them around that place; the tutorial's card offers the way, and it works.
//     (Until 2026-12-31 this case moved the star to an empty point in space by hand. The
//     server refuses such a jump and puts the star back, as it should, so the case passed or
//     failed with the timing; now the player gets there the way a real one does.)
//  C. closed the tab before they had been anywhere: what is saved is the point every new
//     star is made at. That is not a place they left off: they start in Firstlight.
// Run against the rig (`scripts/verify/rig/up.sh`) or `npm run dev` + the sync-service.
import { launch, open, sleep, session, savedPlayer, plantWorld, waitFor, walkTo, store, WEB, RIG_DIR } from "./browser.mjs";

const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const FAR_WORLD = { x: 2100, y: 0, z: 1500 };
const FRESH = { x: 0, y: 2, z: 60 }; // shared/startPlace.ts → FRESH_START
// SLOW=<n> (browser.mjs) divides the page's CPU by n: the waits for this script's own set-up get that much longer
const K = Math.max(1, Number(process.env.SLOW) || 1);
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const world = (page) => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId);
const step = (page) => store(page, "stores/tutorialStore", "useTutorialStore", (s) => s.step);
const inside = (page) => page.evaluate(async () => { const s = (await import("/src/systems/InteriorController.ts")).interiorController.state; return { x: s.x, z: s.z }; });
const star = (page) => page.evaluate(async () => { const p = (await import("/src/systems/FlightController.ts")).flightController.position; return { x: p.x, y: p.y, z: p.z }; });
const far = (a, b) => Math.hypot(a.x - b.x, (a.y ?? 0) - (b.y ?? 0), a.z - b.z);
/** Out of whatever world they are in, the star parked at `at` (leaving by the door puts it beside the portal a moment later: wait that out). */
const intoSpace = async (page, at) => {
  await page.evaluate(async () => {
    const { useUniverseStore } = await import("/src/stores/universeStore.ts");
    if (useUniverseStore.getState().activeWorldId) useUniverseStore.getState().exitWorld(true);
  });
  await waitFor(async () => (await world(page)) === null, 30000);
  for (let i = 0; i < 6 * K; i++) {
    await sleep(2500);
    if (far(await star(page), at) < 0.5) return;
    await page.evaluate(async (at) => {
      const { flightController: f } = await import("/src/systems/FlightController.ts");
      // As an arrival by card does: the beginner's leash holds them around where they were put, not back at Origin
      (await import("/src/systems/leash.ts")).grantLeashTo(at);
      f.reset(f.position.clone().set(at.x, at.y, at.z), f.quaternion.clone());
    }, at);
  }
};
/** What the server has saved for this player (the browser's copy is written at the same time). */
const saved = (page) => page.evaluate(async () => {
  const { AUTH_URL } = await import("/src/lib/player.ts");
  const r = await fetch(`${AUTH_URL}/api/player/location`, { credentials: "include" });
  return r.ok ? (await r.json()).location : null;
});
const first = async (ctx) => {
  const page = await open(browser, WEB, "phone", ctx, { firstTimer: true });
  await session(page, 40000, 5, { firstTimer: true });
  return page;
};
const inFirstlight = (page, ms = 60000) => waitFor(async () => (await world(page)) === ORIGIN && (await step(page)) === "walk", ms);

/** A first visit ends in Firstlight; on a machine too slow for the ladder to land them, by the card's own way there. */
async function firstVisit(page) {
  let landed = await inFirstlight(page);
  if (!landed) {
    console.log("note: the ladder came too late to land this page; taking the card's way to Firstlight (as check-firstlight.mjs does)");
    await waitFor(() => page.$("#tutorial-back"), 30000);
    await page.evaluate(() => document.querySelector("#tutorial-back").click());
    landed = await inFirstlight(page);
  }
  return landed;
}

const browser = await launch();

// ── A. left off inside the village ──
{
  const ctx = await browser.createBrowserContext();
  let page = await first(ctx);
  const landed = await firstVisit(page);
  check("A: a first visit with no card starts in Firstlight, at the first step", !!landed);
  await sleep(2500);
  const start = await inside(page);
  const spot = { x: start.x + 3, z: start.z - 2.5 };
  const y = (await page.evaluate(async () => (await import("/src/systems/InteriorController.ts")).interiorController.state.y));
  await walkTo(page, spot.x, y, spot.z, 3);
  const kept = await waitFor(async () => { const l = await saved(page); return l?.world?.id === ORIGIN && far(l.world, spot) < 0.6 ? l : null; }, 30000 * K);
  check("A: the spot they walked to is saved", !!kept, `(${spot.x.toFixed(1)}, ${spot.z.toFixed(1)}; ${far(start, spot).toFixed(1)} m from where they started)`);
  await page.close();
  page = await first(ctx);
  const back = await waitFor(async () => (await world(page)) === ORIGIN && far(await inside(page), spot) < 1.2, 90000);
  await sleep(4000); // long enough for a landing to have moved them, had there been one
  const now = await inside(page);
  check("A: back with no card, they stand where they left off, not at the step's starting place", !!back && far(now, spot) < 1.2 && far(now, start) > 2,
    `(${far(now, spot).toFixed(2)} m from their spot, ${far(now, start).toFixed(2)} m from the starting place)`);
  check("A: the step in hand is still the first one", (await step(page)) === "walk");
  await page.screenshot({ path: `${RIG_DIR}/left-off-A.png` });
  await ctx.close();
}

// ── B. left off in space beside the world their card opened, far from Origin, the first steps not done ──
{
  // Somebody's world, far beyond the Frontier (planted by a saved player in a browser of their own)
  let ctx = await browser.createBrowserContext();
  let page = await open(browser, WEB, "phone", ctx);
  await waitFor(() => page.$(".touch-overlay"), 60000);
  await session(page, 40000, 5);
  await savedPlayer(page);
  const theirs = await plantWorld(page, "Left Off World", FAR_WORLD);
  await ctx.close();

  // A first-timer taps its card and lands inside it (a guest has no ladder: tap again until this browser has its player)
  ctx = await browser.createBrowserContext();
  page = await open(browser, WEB + "w/" + theirs, "phone", ctx, { firstTimer: true });
  for (let i = 0; i < 5; i++) {
    await waitFor(() => page.$(".touch-overlay"), 60000);
    await waitFor(async () => (await world(page)) === theirs, 60000, 500);
    const me = await waitFor(() => page.evaluate(async () => { const p = (await import("/src/lib/player.ts")).getPlayerSnapshot(); return p ? { guest: p.isGuest } : null; }), 40000);
    if (me && !me.guest) break;
    console.log("sign-in ran past the app's 5 s on this machine; tapping the card again");
    await page.goto(WEB + "w/" + theirs, { waitUntil: "domcontentloaded" });
  }
  check("B: a first-timer's card for a far world lands them inside it", (await world(page)) === theirs && (await step(page)) === "walk", `(in ${await world(page)}, step ${await step(page)})`);
  const at = await page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(id)?.resolvedPosition ?? null, theirs);
  await sleep(2500);
  // They leave by the door and close the tab out there, beside the world
  await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));
  await waitFor(async () => (await world(page)) === null, 30000);
  await sleep(6000 * K); // the star is put beside the portal a moment after leaving, and comes to rest
  const spot = (l) => ({ x: l.flight.p[0], y: l.flight.p[1], z: l.flight.p[2] });
  const kept = at && await waitFor(async () => { const l = await saved(page); return l && !l.world && far(spot(l), at) < 150 && far(spot(l), await star(page)) < 5 ? l : null; }, 30000 * K);
  const left = kept ? spot(kept) : FAR_WORLD;
  check("B: a place in space beside that world, far from Origin, is saved", !!kept && Math.hypot(left.x, left.y, left.z) > 1000, kept ? `(${far(left, at).toFixed(1)} u from the world)` : "");
  await page.close();
  page = await first(ctx);
  await waitFor(() => page.$(".canvas-container canvas"), 60000);
  const there = await waitFor(async () => (await world(page)) === null && far(await star(page), left) < 25, 60000);
  await sleep(12000); // past the ladder's wait: a late landing would have happened by now
  const w = await world(page), p = await star(page);
  check("B: back with no card, they are out there, not in Firstlight", !!there && w === null && far(p, left) < 25, `(in ${w ?? "space"}, ${far(p, left).toFixed(1)} u from where they left off)`);
  const held = await page.evaluate(async () => {
    const { leashNow } = await import("/src/systems/leash.ts");
    const p = (await import("/src/systems/FlightController.ts")).flightController.position;
    return leashNow({ x: p.x, y: p.y, z: p.z });
  });
  check("B: the leash holds them around where they left off, not around Origin", !!held.center && far(held.center, left) < 1 && held.radius === 150, JSON.stringify(held));
  const offer = await waitFor(() => page.$("#tutorial-back"), 30000);
  check("B: the tutorial's card offers the way to Firstlight", !!offer);
  await page.screenshot({ path: `${RIG_DIR}/left-off-B.png` });
  if (offer) {
    await page.evaluate(() => document.querySelector("#tutorial-back").click());
    check("B: and it takes them there", !!(await inFirstlight(page)));
  }
  await ctx.close();
}

// ── C. nothing but the point a new star is made at ──
{
  const ctx = await browser.createBrowserContext();
  let page = await first(ctx);
  await firstVisit(page);
  await sleep(2500);
  await intoSpace(page, FRESH);
  const kept = await waitFor(async () => { const l = await saved(page); return l && !l.world && far({ x: l.flight.p[0], y: l.flight.p[1], z: l.flight.p[2] }, FRESH) < 0.5 ? l : null; }, 30000 * K);
  check("C: what is saved is the point a new star is made at, in space", !!kept);
  await page.close();
  page = await first(ctx);
  check("C: back with no card, they start in Firstlight", !!(await inFirstlight(page, 90000)), `(in ${await world(page)}, step ${await step(page)})`);
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
