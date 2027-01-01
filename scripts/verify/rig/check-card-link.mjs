// A card tap (teleport link) decides where you arrive, also for a player this browser
// already knows (2026-12-10: the saved spot used to be restored on top of the teleport).
// Origin's card: a first-timer lands in Firstlight (Phase 11, slice 3; check-firstlight.mjs walks it); a
// returning player lands inside Origin, at the Mana Well (slice 1; check-origin-inside.mjs walks the inside).
// A card for any other world opens that world, for a first-timer too (Q1 taken back, Alex 2026-12-31),
// and the leash then holds them around it. Run against the rig or `npm run dev` + the sync-service.
import { launch, open, waitFor, sleep, session, savedPlayer, plantWorld, WEB } from "./browser.mjs";

const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const probe = (page) => page.evaluate(async () => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const { useTeleportStore } = await import("/src/systems/TeleportSystem.ts");
  const { targetLock: w } = await import("/src/systems/TargetLock.ts");
  const p = f.getState().position;
  return { path: location.pathname, dist: Math.hypot(p.x, p.y, p.z), notice: useTeleportStore.getState().notice?.detail ?? null, lock: w.getState?.().lockedTarget?.name ?? null };
});
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const browser = await launch();
// 1. A brand-new player taps the Origin card: since Phase 11's tutorial they land in Firstlight, inside Origin
let ctx = await browser.createBrowserContext();
let page = await open(browser, WEB + "w/" + ORIGIN, "phone", ctx, { firstTimer: true });
await waitFor(() => page.$(".touch-overlay"), 60000);
const inWorld = (page) => page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId);
// On a slow machine sign-in can run past the app's 5 s, and a player with no session has no tutorial (the game
// is as it was). `session` loads the page again when that happens; the card's link is gone by then (the address
// bar is back to /), and a first-timer with no card lands in Firstlight just the same.
// The arrival notice is up for a few seconds, and may come while sign-in is still being waited for: note it whenever it shows
let said = null, watching = true;
const watch = (async () => { while (watching) { said = (await probe(page).catch(() => null))?.notice ?? said; await sleep(200); } })();
await session(page, 40000, 5, { firstTimer: true });
await waitFor(() => page.$(".touch-overlay"), 60000);
await waitFor(async () => (await inWorld(page)) === ORIGIN && said === "Where everyone starts", 60000, 500);
watching = false;
await watch;
let s = await probe(page);
check("new player: lands inside Origin, in Firstlight", (await inWorld(page)) === ORIGIN, `(in ${await inWorld(page)})`);
check("new player: the arrival notice says so", said === "Where everyone starts", `(${said})`);
check("new player: the address bar is back to /", s.path === "/");
await ctx.close();

// 1b. A brand-new player taps a card for somebody's world, far beyond the Frontier: it opens that world
const FAR = { x: 2400, y: 0, z: -1800 };
ctx = await browser.createBrowserContext();
page = await open(browser, WEB, "phone", ctx);
await waitFor(() => page.$(".touch-overlay"), 60000);
await session(page, 40000, 5);
await savedPlayer(page);
const farWorld = await plantWorld(page, "Far World", FAR);
await ctx.close();
ctx = await browser.createBrowserContext();
page = await open(browser, WEB + "w/" + farWorld, "phone", ctx, { firstTimer: true });
await waitFor(() => page.$(".touch-overlay"), 60000);
check("new player, a world's card: lands inside that world on the first tap", !!(await waitFor(async () => (await inWorld(page)) === farWorld, 60000, 500)), `(in ${await inWorld(page)})`);
// On a slow machine sign-in can run past the app's 5 s and the page is a guest, who has no ladder and so no leash.
// Tap the card again until this browser has its player (a second tap is a new page load, as on a phone).
for (let i = 0; i < 4; i++) {
  const me = await waitFor(() => page.evaluate(async () => { const p = (await import("/src/lib/player.ts")).getPlayerSnapshot(); return p ? { guest: p.isGuest } : null; }), 40000);
  if (me && !me.guest) break;
  console.log("sign-in ran past the app's 5 s on this machine; tapping the card again");
  await page.goto(WEB + "w/" + farWorld, { waitUntil: "domcontentloaded" });
  await waitFor(() => page.$(".touch-overlay"), 60000);
  await waitFor(async () => (await inWorld(page)) === farWorld, 60000, 500);
}
const held = await waitFor(() => page.evaluate(async () => {
  const { leashNow, leashRadius } = await import("/src/systems/leash.ts");
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const p = f.position;
  const l = leashNow({ x: p.x, y: p.y, z: p.z });
  return leashRadius() === null ? null : { origin: leashRadius(), radius: l.radius, center: l.center, at: { x: p.x, y: p.y, z: p.z } };
}), 40000, 1000);
// (the server may have settled the world some way from where it was asked for: read where it is)
const farAt = await page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(id)?.resolvedPosition ?? null, farWorld);
check("new player, a world's card: the leash holds them around that world, not around Origin", !!held?.center && !!farAt && Math.hypot(held.center.x - farAt.x, held.center.y - farAt.y, held.center.z - farAt.z) < 0.01 && held.radius === 150 && Math.hypot(farAt.x, farAt.y, farAt.z) > 1000, JSON.stringify({ held, farAt }));
// Left to themselves nothing moves them to Firstlight
await sleep(8000);
check("new player, a world's card: still there a while later (nothing moves them to Firstlight)", (await inWorld(page)) === farWorld, `(in ${await inWorld(page)})`);
await ctx.close();

// 2. A player this browser knows (a saved spot 60 u out) taps the Origin card
ctx = await browser.createBrowserContext();
page = await open(browser, WEB, "phone", ctx);
await waitFor(() => page.$(".touch-overlay"), 60000);
await sleep(7000); // long enough for the spot to be saved here and on the server
s = await probe(page);
check("returning player: first visit starts at the usual spawn", s.dist > 50, `(${s.dist.toFixed(1)} u)`);
await page.close();
page = await open(browser, WEB + "w/" + ORIGIN, "phone", ctx);
await waitFor(() => page.$(".touch-overlay"), 60000);
await sleep(6000); // past the saved-spot read (server wait is 3 s)
s = await probe(page);
const inside = await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId);
check("returning player: the card takes them inside Origin, not back to the saved spot", inside === ORIGIN, `(in ${inside})`);
check("returning player: in space they are beside the portal (where the door lets them out)", s.dist > 13 && s.dist < 17, `(${s.dist.toFixed(1)} u from Origin)`);
await page.close();
// 3. …and a plain reload afterwards returns to where they were (the saved spot still works)
page = await open(browser, WEB, "phone", ctx);
await waitFor(() => page.$(".touch-overlay"), 60000);
await sleep(6000);
s = await probe(page);
check("returning player: a plain visit afterwards restores the saved spot near the portal", s.dist > 13 && s.dist < 17, `(${s.dist.toFixed(1)} u)`);
await browser.close();
process.exit(failed ? 1 : 0);
