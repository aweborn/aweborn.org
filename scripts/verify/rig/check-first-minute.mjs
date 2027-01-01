// The first minute for someone who isn't a gamer (playtest 2026-12-21): the camera starts
// further out, Origin's card arrives far enough back to see the portal whole, THRUST is on
// or off with no brake however the thumb drifts, and the STEER stick and a drag on open
// space turn the star by about the same amount for the same thumb travel.
// At a desk (play test 2027-01-01): the key that enters a world says so when a world or the
// portal is in reach, "F  Enter Origin", and its cap in the key map lights up; a phone shows
// nothing new (it has the ENTER button). `VP=phone|small|desktop` runs one size.
// Run against the rig or `npm run dev` + the sync-service.
import { launch, open, waitFor, sleep, standAt, savedPlayer, plantWorld, WEB, RIG_DIR } from "./browser.mjs";

const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const state = (page) => page.evaluate(async () => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const { cameraController: c } = await import("/src/systems/CameraController.ts");
  const { inputManager: im } = await import("/src/systems/InputManager.ts");
  const s = f.getState();
  const a = im.getActions();
  return {
    dist: Math.hypot(s.position.x, s.position.y, s.position.z),
    speed: Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z),
    q: [s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w],
    mode: s.navigationMode, cam: c._currentDistance, camTarget: c._targetDistance,
    thrust: a.thrust, brake: a.brake,
  };
});
const angle = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); };
const rect = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 } : null; }, sel);
// Flight is measured in the game's own 60 Hz ticks, never in wall time: the game steps at most
// four ticks per drawn frame (Scene.tsx), so on a machine that draws a frame or two a second
// "sleep 500 ms" is one frame of flight or none, and four of these checks failed there (2026-12-28)
// while the game was doing the right thing. `ticks` wraps flightController.step once per page and
// keeps, for every tick, whether a turn was asked for and the star's heading after it.
const ticks = (page) => page.evaluate(async () => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  if (!window.__ticks) {
    const log = (window.__ticks = []);
    const step = f.step.bind(f);
    f.step = (input, world) => { const r = step(input, world); log.push({ turn: input.yaw !== 0 || input.pitch !== 0, q: [f.quaternion.x, f.quaternion.y, f.quaternion.z, f.quaternion.w] }); return r; };
  }
  return window.__ticks.length;
});
/** Wait until the game has flown `n` more ticks (and `also`, if given, holds). */
const afterTicks = async (page, n, also = async () => true) => {
  const from = await ticks(page);
  return waitFor(async () => (await ticks(page)) >= from + n && (await also()), 90000, 100);
};
/** The turn made by the first `n` ticks that asked for one, counted from tick `from`; null if there were fewer. */
const turnOver = (page, from, n) => page.evaluate((from, n) => {
  const log = window.__ticks;
  const first = log.findIndex((t, i) => i >= from && t.turn);
  if (first < 0) return null;
  let last = first, seen = 0;
  for (let i = first; i < log.length && seen < n; i++) if (log[i].turn) { last = i; seen++; }
  if (seen < n) return null;
  const a = first > 0 ? log[first - 1].q : null, b = log[last].q;
  if (!a) return null;
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}, from, n);
/** The turn made by every tick from `from` on. */
const turnSince = (page, from) => page.evaluate((from) => {
  const log = window.__ticks;
  if (from < 1 || log.length <= from) return 0;
  const a = log[from - 1].q, b = log[log.length - 1].q;
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}, from);
const pendingDrag = (page) => page.evaluate(async () => {
  const m = await import("/src/systems/TouchInputAdapter.ts");
  const t = Object.values(m).find((v) => v && typeof v === "object" && "_spaceYawPending" in v);
  return t ? Math.abs(t._spaceYawPending) + Math.abs(t._spacePitchPending) : null;
});
/** The desktop prompt as the player sees it: shown or not, its key, its words, where it is, and whether the key's cap is lit. */
const enterPrompt = (page) => page.evaluate(async () => {
  const { sceneHints } = await import("/src/systems/tapTargeting.ts");
  const el = document.querySelector("#hud-enter-prompt");
  const r = el?.getBoundingClientRect();
  const box = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
  const hits = !r ? [] : [".hud-keyboard", ".hud-bottom-left", ".hud-top-left", ".hud-top-center", ".tutorial-card", ".chat-panel", "#touch-btn-enter"]
    .filter((sel) => box(sel).some((b) => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top));
  return {
    canEnter: sceneHints.canEnter,
    shown: !!el && getComputedStyle(el).display !== "none" && r.width > 0,
    key: el?.querySelector("kbd")?.textContent ?? null,
    text: el?.querySelector(".hud-enter-prompt-text")?.textContent ?? null,
    rect: r ? { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) } : null,
    hits,
    litCaps: [...document.querySelectorAll(".hud-keycap--hint")].map((e) => e.textContent),
  };
});
/** Put the star `dist` u from the portal, stopped (flying there is checked above; this is about what shows on arrival). */
const starAt = (page, dist) => page.evaluate(async (dist) => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  f.position.set(0, 0, dist);
  f.velocity?.set?.(0, 0, 0);
}, dist);
const HOLD_TICKS = 30; // MATCH_HOLD_S (0.5 s) at 60 Hz
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const browser = await launch();
const SIZES = (process.env.VP ?? "phone,small,desktop").split(",");
for (const size of SIZES.filter((s) => s !== "desktop")) {
  const ctx = await browser.createBrowserContext();
  // The player whose first minute of flying this is: the tutorial's steps on the ground are behind them and
  // flying is left (browser.mjs → flyLeft). Origin's card puts them out at the portal, as a first visit always was.
  const page = await open(browser, WEB + "w/" + ORIGIN, size, ctx, { flyLeft: true });
  await waitFor(() => page.$(".touch-overlay"), 60000);
  // Where a card lands is decided once the ladder has been read (sign-in first): wait for the arrival, not a fixed time
  await waitFor(async () => (await state(page)).dist < 20, 60000);
  await sleep(2500);
  await sleep(400);
  const vp = page.viewport();
  let s = await state(page);

  // 1. Start further out
  check(`${size}: the camera starts between Medium (7) and Far (14)`, s.camTarget > 8 && s.camTarget < 12, `(${s.camTarget})`);

  // 2. Origin's card: far enough back that the portal's ring (r = 3) and some sky fit the width
  check(`${size}: the Origin card arrives well back from the portal`, s.dist > 13 && s.dist < 17, `(${s.dist.toFixed(1)} u)`);
  const halfWidthAtPortal = (s.dist + s.cam) * Math.tan(Math.PI / 6) * (vp.width / vp.height);
  const share = 3 / halfWidthAtPortal;
  check(`${size}: the portal's ring takes under two thirds of the screen's width`, share < 0.66, `(${Math.round(share * 100)}%; it was about ${Math.round(100 * 3 / ((7 + 7) * Math.tan(Math.PI / 6) * (vp.width / vp.height)))}% before)`);
  await page.screenshot({ path: `${RIG_DIR}/first-minute-arrival-${size}.png` });

  // 3. THRUST is on or off
  const label = await page.evaluate(() => { const b = document.querySelector("#touch-btn-thrust"); return { text: b?.textContent, aria: b?.getAttribute("aria-label") }; });
  check(`${size}: the THRUST button says nothing about braking`, label.text === "THRUST" && !/brake/i.test(label.aria ?? ""), `(${JSON.stringify(label)})`);
  const t = await rect(page, "#touch-btn-thrust");
  await ticks(page);
  await page.touchscreen.touchStart(t.x, t.y);
  await afterTicks(page, 2, async () => (await state(page)).speed > 1);
  s = await state(page);
  check(`${size}: holding THRUST flies`, s.thrust && !s.brake && s.speed > 1, `(speed ${s.speed.toFixed(1)}, ${s.mode})`);
  for (let i = 1; i <= 8; i++) { await page.touchscreen.touchMove(t.x + i * 2, t.y + i * 10); await sleep(20); } // thumb slides 80 px down
  await afterTicks(page, 6);
  s = await state(page);
  check(`${size}: sliding the thumb down keeps flying, no brake`, s.thrust && !s.brake && s.speed > 1, `(thrust ${s.thrust}, brake ${s.brake}, speed ${s.speed.toFixed(1)})`);
  await page.touchscreen.touchEnd();
  // DRIVE has no coasting: the first tick that sees the button up stops the star. Give it the
  // rest of the frame that was being drawn (at most 4 ticks) and one whole frame more.
  await waitFor(async () => !(await state(page)).thrust, 30000, 50);
  await afterTicks(page, 8);
  s = await state(page);
  check(`${size}: letting go stops the star within 8 ticks (DRIVE, where beginners start)`, !s.thrust && s.mode === "drive" && s.speed < 0.05, `(speed ${s.speed.toFixed(2)}, ${s.mode})`);

  // 4. Stick and drag: the same thumb travel turns the star about the same amount.
  // The stick is a speed, so it is measured over exactly MATCH_HOLD_S of flight (30 ticks that
  // ask for a turn), however long that takes to draw; the drag is an amount, so the finger
  // rests until the game has paid the whole turn out.
  const st = await rect(page, ".touch-joystick-base");
  const travel = Math.round(st.r * 0.6);
  let from = await ticks(page);
  await page.touchscreen.touchStart(st.x, st.y);
  await page.touchscreen.touchMove(st.x + travel, st.y);
  const stickTurn = await waitFor(() => turnOver(page, from, HOLD_TICKS), 120000, 100);
  await page.touchscreen.touchEnd();
  await waitFor(async () => { const n = await ticks(page); await sleep(150); return (await ticks(page)) > n && (await page.evaluate(() => !window.__ticks.at(-1).turn)); }, 30000, 50);
  from = await ticks(page);
  const cx = vp.width / 2, cy = vp.height * 0.4, lead = 14; // the first 12 px only decide tap or drag
  await page.touchscreen.touchStart(cx - lead, cy);
  for (let i = 1; i <= 10; i++) { await page.touchscreen.touchMove(cx - lead + ((lead + travel) * i) / 10, cy); await sleep(30); }
  const paid = await waitFor(async () => (await pendingDrag(page)) === 0 && (await afterTicks(page, 4)), 120000, 100);
  await page.touchscreen.touchEnd();
  await afterTicks(page, 4);
  const dragTurn = await turnSince(page, from);
  const ratio = stickTurn / dragTurn;
  check(`${size}: the drag's whole turn is paid out while the finger rests`, !!paid);
  // The exact rule is shared/touchSteer.test.ts (within MATCH_FACTOR = 1.7); here the stick's smoothing and the frame the finger lands in add a little
  check(`${size}: ${travel} px on the stick for half a second of flight ≈ ${travel} px of drag`, stickTurn !== null && ratio > 0.5 && ratio < 2, `(stick ${stickTurn?.toFixed(2)} rad, drag ${dragTurn.toFixed(2)} rad, ratio ${ratio.toFixed(2)})`);

  // 5. At the portal a phone has its ENTER button and nothing new (play test 2027-01-01)
  await starAt(page, 3);
  await waitFor(async () => (await enterPrompt(page)).canEnter, 60000, 100);
  await afterTicks(page, 4);
  const p = await enterPrompt(page);
  const enterBtn = await page.evaluate(() => { const b = document.querySelector("#touch-btn-enter"); return !!b && getComputedStyle(b).display !== "none" && b.getBoundingClientRect().width > 0; });
  check(`${size}: at the portal the ENTER button shows`, p.canEnter && enterBtn, `(canEnter ${p.canEnter}, button ${enterBtn})`);
  check(`${size}: no key prompt and no lit key cap on a phone`, !p.shown && (await page.evaluate(() => [...document.querySelectorAll(".hud-keycap--hint")].every((e) => e.getBoundingClientRect().width === 0))), `(${JSON.stringify(p)})`);
  await page.screenshot({ path: `${RIG_DIR}/first-minute-portal-${size}.png` });

  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}

// At a desk: the key that enters says so when the portal is in reach (play test 2027-01-01)
if (SIZES.includes("desktop")) {
  const size = "desktop";
  const ctx = await browser.createBrowserContext();
  const page = await open(browser, WEB + "w/" + ORIGIN, size, ctx, { flyLeft: true });
  await waitFor(() => page.$(".hud-keyboard"), 60000);
  await waitFor(async () => (await state(page)).dist < 20, 60000);
  await sleep(2500);
  await ticks(page);
  let p = await enterPrompt(page);
  check(`${size}: out of reach of the portal there is no prompt and no lit cap`, !p.canEnter && !p.shown && p.litCaps.length === 0, `(${JSON.stringify(p)})`);

  // Fly in with the thrust key, as the player would; the star arrives facing the portal
  await page.keyboard.down("KeyW");
  const reached = await waitFor(async () => (await enterPrompt(page)).shown, 120000, 100);
  await page.keyboard.up("KeyW");
  await afterTicks(page, 8);
  p = await enterPrompt(page);
  check(`${size}: flying up to the portal brings the prompt`, !!reached && p.canEnter && p.shown, `(${(await state(page)).dist.toFixed(1)} u from the portal)`);
  check(`${size}: it shows the key and what it does`, p.key === "F" && p.text === "Enter Origin", `(${JSON.stringify({ key: p.key, text: p.text })})`);
  check(`${size}: the F cap in the key map is lit, and only that one`, p.litCaps.length === 1 && p.litCaps[0] === "F", `(${JSON.stringify(p.litCaps)})`);
  const vp = page.viewport();
  const mid = p.rect ? (p.rect.left + p.rect.right) / 2 : 0;
  check(`${size}: bottom centre, on screen and clear of the rest of the HUD`, !!p.rect && Math.abs(mid - vp.width / 2) < 4 && p.rect.top > vp.height / 2 && p.rect.bottom < vp.height && p.hits.length === 0, `(${JSON.stringify(p.rect)}, over ${JSON.stringify(p.hits)})`);
  await page.screenshot({ path: `${RIG_DIR}/first-minute-enter-prompt-${size}.png` });

  // The key is read from the player's bindings, not written as "F"
  await page.evaluate(async () => (await import("/src/stores/keybindingStore.ts")).useKeybindingStore.getState().rebind("interact", "KeyJ"));
  p = await waitFor(async () => { const q = await enterPrompt(page); return q.key === "J" ? q : null; }, 15000, 100);
  check(`${size}: after a remap to J (a free key) the prompt and the lit cap say J`, !!p && p.litCaps.length === 1 && p.litCaps[0] === "J", `(${JSON.stringify(p && { key: p.key, lit: p.litCaps })})`);

  // Pressing it goes in, and the prompt goes
  // Held until the game has drawn a frame with it down: a tap can be shorter than one frame on a slow machine
  await page.keyboard.down("KeyJ");
  const inside = await waitFor(() => page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldId === id, ORIGIN), 60000, 200);
  await page.keyboard.up("KeyJ");
  check(`${size}: the key enters Origin`, !!inside);
  const gone = await waitFor(async () => !(await enterPrompt(page)).shown, 60000, 200);
  check(`${size}: inside, with nothing in reach, the prompt is gone`, !!gone);

  // Inside a world the same prompt names the world's own key (C) and what it does here
  const fx = await page.evaluate(async () => (await import("/shared/origin-interior.ts")).ORIGIN_FIXTURES);
  await sleep(2500);
  await standAt(page, fx.wellkeeper.x - 1.2, 0, fx.wellkeeper.z + 1.2);
  p = await waitFor(async () => { const q = await enterPrompt(page); return q.shown ? q : null; }, 30000, 200);
  check(`${size}: beside the Wellkeeper it says C, Talk to the Wellkeeper`, !!p && p.key === "C" && p.text === "Talk to the Wellkeeper" && p.hits.length === 0, `(${JSON.stringify(p && { key: p.key, text: p.text, rect: p.rect, hits: p.hits })})`);
  await page.screenshot({ path: `${RIG_DIR}/first-minute-talk-prompt-${size}.png` });
  await page.keyboard.down("KeyC");
  const talking = await waitFor(async () => !(await enterPrompt(page)).shown, 30000, 200);
  await page.keyboard.up("KeyC");
  check(`${size}: with his sheet open the prompt is away`, !!talking);
  await standAt(page, fx.door.x, 0, fx.door.z - 1.5);
  p = await waitFor(async () => { const q = await enterPrompt(page); return q.shown && /Leave/.test(q.text) ? q : null; }, 30000, 200);
  check(`${size}: at the door it says C, Leave for space`, !!p && p.key === "C" && p.text === "Leave for space", `(${JSON.stringify(p && { key: p.key, text: p.text })})`);

  // A world someone planted: the prompt names it (the play tester's case; the portal above is Origin's door)
  const ctx2 = await browser.createBrowserContext();
  const page2 = await open(browser, WEB, size, ctx2);
  await savedPlayer(page2);
  const worldId = await plantWorld(page2, "Rig Prompt World", { x: 60, y: 0, z: 60 }); // inside a new player's leash, which pulls the star back from further out
  await waitFor(() => page2.$(".hud-keyboard"), 60000);
  const at = await waitFor(() => page2.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(id)?.resolvedPosition ?? null, worldId), 60000);
  await page2.evaluate(async (at) => {
    const { flightController: f } = await import("/src/systems/FlightController.ts");
    f.position.set(at.x, at.y, at.z + 2.5);
    f.velocity.set(0, 0, 0);
  }, at);
  p = await waitFor(async () => { const q = await enterPrompt(page2); return q.shown ? q : null; }, 60000, 200);
  check(`${size}: beside a planted world it says F, Enter and the world's name`, !!p && p.key === "F" && p.text === "Enter Rig Prompt World" && p.litCaps.join() === "F" && p.hits.length === 0, `(${JSON.stringify(p && { key: p.key, text: p.text, lit: p.litCaps, rect: p.rect, hits: p.hits })})`);
  await page2.screenshot({ path: `${RIG_DIR}/first-minute-enter-world-${size}.png` });
  const errs2 = page2.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors beside the planted world`, errs2.length === 0, errs2.slice(0, 2).join(" | "));
  await ctx2.close();

  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
