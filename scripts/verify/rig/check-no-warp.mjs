// Warp is removed (Alex, 2026-12-31: "Let's remove warp. We want it to feel vast!").
// A saved player who has "played before" (chapter 5) plants a world out of lock-on range,
// sights it, and goes back to Origin. Then, at four screen sizes:
//  - there is no WARP button, and the desktop key caps show no Shift;
//  - holding Shift with a world locked moves nothing and charges nothing;
//  - the World Index's detail has "Show the way" where "Warp here" was, it is open to a
//    chapter-5 player (warp was shut until chapter 7), and tapping it locks the far world:
//    the target chip names it, the star stays where it is (no leap), and the lock holds
//    though the world is out of range;
//  - Your journey calls chapter 7 "Voyager";
//  - no text on any of those screens says "warp".
// Run against the rig (`scripts/verify/rig/up.sh`) or `npm run dev` + the sync-service.
import { launch, open, waitFor, sleep, session, savedPlayer, plantWorld, WEB, RIG_DIR } from "./browser.mjs";

const FAR_AT = { x: 320, y: 20, z: -260 }; // about 410 u from Origin; lock-on range is 200 u
const HOME = { x: 0, y: 4, z: 40 };
const SIZES = (process.env.VP ?? "phone,small,landscape,desktop").split(",");
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const put = (page, at) => page.evaluate(async (at) => {
  const { useUniverseStore } = await import("/src/stores/universeStore.ts");
  const { flightController } = await import("/src/systems/FlightController.ts");
  if (useUniverseStore.getState().activeWorldId) useUniverseStore.getState().exitWorld(true);
  flightController.position.set(at.x, at.y, at.z);
  flightController.velocity.set(0, 0, 0);
}, at);
const state = (page) => page.evaluate(async () => {
  const { targetLock } = await import("/src/systems/TargetLock.ts");
  const { flightController } = await import("/src/systems/FlightController.ts");
  const { useUniverseStore } = await import("/src/stores/universeStore.ts");
  const { useWorldIndexStore } = await import("/src/stores/worldIndexStore.ts");
  const w = targetLock.getState();
  const p = flightController.position;
  const box = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; };
  return {
    phase: w.phase, locked: w.lockedTarget?.id ?? null, keys: Object.keys(w).sort().join(","),
    pos: [p.x, p.y, p.z], inWorld: useUniverseStore.getState().activeWorldId,
    indexOpen: useWorldIndexStore.getState().open,
    chip: document.querySelector("#hud-target-chip .hud-target-name")?.textContent ?? null,
    chipDistance: document.querySelector("#hud-target-chip .hud-target-distance")?.textContent ?? null,
    pointer: !!document.querySelector(".hud-target-pointer-label") || !!document.querySelector(".hud-lock-diamond"),
    warpBtn: !!document.querySelector("#touch-btn-warp"), oldIndexBtn: !!document.querySelector("#wi-warp"),
    chargeRing: !!document.querySelector(".hud-warp-charge-ring"),
    keyboard: document.querySelector(".hud-keyboard")?.innerText ?? null,
    way: box("#wi-show-way"), wayText: document.querySelector("#wi-show-way")?.textContent ?? null,
    wayDisabled: document.querySelector("#wi-show-way")?.disabled ?? null,
    wayHeight: document.querySelector("#wi-show-way")?.offsetHeight ?? null, // as laid out: the sheet scales in while it opens
    hint: [...document.querySelectorAll(".wi-hint")].map((e) => e.textContent).join(" | "),
    says: (document.body.innerText.match(/[^\n]*warp[^\n]*/i) ?? [null])[0],
    vw: window.innerWidth, vh: window.innerHeight,
  };
});
const moved = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const browser = await launch();
const ctx = await browser.createBrowserContext();
const first = await open(browser, WEB, "phone", ctx);
await savedPlayer(first);
const worldId = await plantWorld(first, "Far World", FAR_AT);
console.log(`planted ${worldId}, ${Math.hypot(FAR_AT.x, FAR_AT.y, FAR_AT.z).toFixed(0)} u from Origin`);
await first.close();

for (const size of SIZES) {
  console.log(`\n── ${size} ──`);
  const page = await open(browser, WEB, size, ctx);
  await session(page);
  await sleep(3000);
  const touch = await page.evaluate(() => document.documentElement.classList.contains("touch-ui"));

  // Sight the far world (fly up to it), then go home: it is in the World Index and out of range
  await put(page, { x: FAR_AT.x + 30, y: FAR_AT.y, z: FAR_AT.z });
  const sighted = await waitFor(() => page.evaluate(async (id) => (await import("/src/stores/worldIndexStore.ts")).useWorldIndexStore.getState().entries.has(id), worldId), 40000);
  check("the far world is in the World Index after flying up to it", !!sighted);
  await put(page, HOME);
  const atHome = await waitFor(async () => { const s = await state(page); return s.phase === "locked" && s.locked !== worldId ? s : null; }, 30000);
  check("at Origin the lock is on something in range, not the far world", !!atHome, atHome ? `(locked ${atHome.locked})` : "");

  // 1. Nothing to warp with
  let s = await state(page);
  check("there is no WARP button", !s.warpBtn);
  check("the lock has no charge or leap in it", s.keys.indexOf("charge") < 0 && s.keys.indexOf("leap") < 0, `(${s.keys})`);
  if (!touch) check("the key caps show no Shift", s.keyboard != null && !/shift/i.test(s.keyboard), s.keyboard == null ? "(no key caps on screen)" : "");
  check("nothing on the flight screen says warp", s.says == null, s.says ? `("${s.says}")` : "");

  // 2. Holding Shift does nothing
  const before = s.pos;
  await page.keyboard.down("ShiftLeft");
  await sleep(3500);
  const held = await state(page);
  await page.keyboard.up("ShiftLeft");
  await sleep(1500);
  s = await state(page);
  check("holding Shift for 3.5 s and letting go leaves the star where it was", moved(before, s.pos) < 1 && held.phase === "locked" && s.phase === "locked" && !held.chargeRing,
    `(moved ${moved(before, s.pos).toFixed(2)} u, phase ${held.phase} → ${s.phase})`);

  // 3. The World Index shows the way
  await page.evaluate(async (id) => (await import("/src/stores/worldIndexStore.ts")).useWorldIndexStore.getState().openTo(id), worldId);
  // The button is further down the sheet than a phone shows at first: bring it into view, as a thumb would
  const detail = await waitFor(async () => {
    await page.evaluate(() => document.querySelector("#wi-show-way")?.scrollIntoView({ block: "center" }));
    const d = await state(page);
    return d.way ? d : null;
  }, 20000);
  check('the detail has "Show the way", and no "Warp here"', !!detail && detail.wayText === "Show the way" && !detail.oldIndexBtn, detail ? `("${detail.wayText}")` : "(no button)");
  if (detail) {
    check("it is open to a chapter-5 player", detail.wayDisabled === false);
    check("the button is on the screen and big enough to tap", detail.way.l >= 0 && detail.way.r <= detail.vw && detail.way.t >= 0 && detail.way.b <= detail.vh && detail.wayHeight >= 44,
      `(${Math.round(detail.way.w)} × ${detail.wayHeight} at ${Math.round(detail.way.l)},${Math.round(detail.way.t)} of ${detail.vw} × ${detail.vh})`);
    check("the hint says what it does, and nothing in the index says warp", /arrow/i.test(detail.hint) && detail.says == null, `("${detail.hint}"${detail.says ? `; "${detail.says}"` : ""})`);
    await page.screenshot({ path: `${RIG_DIR}/no-warp-${size}-1-index.png` });
    const start = detail.pos;
    await page.evaluate(() => document.querySelector("#wi-show-way").click());
    const shown = await waitFor(async () => { const d = await state(page); return d.locked === worldId && !d.indexOpen && /Far World/.test(d.chip ?? "") ? d : null; }, 20000);
    check("tapping it closes the index, locks the far world and names it on the target chip", !!shown, shown ? `(chip "${shown.chip.trim()}", ${shown.chipDistance})` : "");
    await sleep(4000);
    s = await state(page);
    check("the lock holds out of range, the HUD points to it, and the star has not moved", s.locked === worldId && s.pointer && moved(start, s.pos) < 1,
      `(moved ${moved(start, s.pos).toFixed(2)} u, ${s.chipDistance})`);
    check("nothing on the screen says warp after that", s.says == null, s.says ? `("${s.says}")` : "");
    await page.screenshot({ path: `${RIG_DIR}/no-warp-${size}-2-way.png` });
  }

  // 4. Your journey
  await page.evaluate(async () => (await import("/src/stores/progressStore.ts")).useProgressStore.getState().setOpen(true));
  const journey = await waitFor(() => page.evaluate(() => document.querySelector("#journey-dialog")?.innerText ?? null), 20000);
  check('Your journey calls chapter 7 "Voyager" and promises no warp', !!journey && /Voyager/.test(journey) && !/warp/i.test(journey) && /Fly without limits/.test(journey));
  await page.screenshot({ path: `${RIG_DIR}/no-warp-${size}-3-journey.png` });

  // The rig serves no card art or fonts and has no payment keys: those 404s are its own
  const errors = page.errors.filter((e) => !/Failed to load resource|net::ERR|fonts|stripe|google|favicon/i.test(e));
  check("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
  await page.close();
}

await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
