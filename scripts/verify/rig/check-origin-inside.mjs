// Origin has an inside (Phase 11, slice 1), against the real server and app.
//
//   1. Someone who has played before, opening the game with no card, starts out in space.
//      (A first-timer lands in Firstlight since slice 3: check-firstlight.mjs, check-card-link.mjs.)
//   2. The portal is Origin's door: at it, ENTER goes inside. An arrival stands in front
//      of the Mana Well with nothing in reach, so nothing is asked of them.
//   3. The Wellkeeper: in reach the button says TALK; his sheet shows his fixed lines and
//      leads to the giving sheet. He says nothing until asked. The sheet fits the screen.
//   4. The card portal: sealed with no card; after a card is tapped it names that world
//      and leads into it.
//   5. The door leads back out to space.
//   6. A returning player's Origin card lands inside.
//   7. Origin is closed: a saved player who is not a builder places nothing (the app says
//      so; the server takes back a write sent anyway). The admin route makes them a
//      builder, and then it holds. The Make sheets don't open for anyone else.
//
// Start from a fresh database: scripts/verify/rig/up.sh. `VP=phone|small|landscape|desktop`
// (default phone). Screenshots go to the rig's folder as origin-<size>-<step>.png.
import { launch, open, waitFor, sleep, session, savedPlayer, plantWorld, standAt, api, store, WEB, RIG_DIR } from "./browser.mjs";

const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";
const size = process.env.VP ?? "phone";
const touch = size !== "desktop";
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const ready = (page) => waitFor(() => page.$(touch ? ".touch-overlay" : ".canvas-container canvas"), 60000);
const shot = (page, step) => page.screenshot({ path: `${RIG_DIR}/origin-${size}-${step}.png` });

const universe = (page, fn, ...a) => store(page, "stores/universeStore", "useUniverseStore", fn, ...a);
const origin = (page, fn, ...a) => store(page, "stores/originStore", "useOriginStore", fn, ...a);
const inWorld = (page) => universe(page, (s) => s.activeWorldId);
const loaded = (page, id) => waitFor(async () => (await inWorld(page)) === id && (await store(page, "stores/worldStore", "useWorldStore", (s) => s.loaded)), 40000);
const fixtures = (page) => page.evaluate(async () => (await import("/shared/origin-interior.ts")).ORIGIN_FIXTURES);
const me = (page) => page.evaluate(async () => { const s = (await import("/src/systems/InteriorController.ts")).interiorController.state; return { x: s.x, y: s.y, z: s.z }; });
const flightDist = (page) => page.evaluate(async () => { const p = (await import("/src/systems/FlightController.ts")).flightController.getState().position; return Math.hypot(p.x, p.y, p.z); });
const flyTo = (page, x, y, z) => page.evaluate(async (x, y, z) => {
  const { flightController } = await import("/src/systems/FlightController.ts");
  flightController.reset(flightController.position.clone().set(x, y, z), flightController.quaternion.clone());
}, x, y, z);
const hints = (page) => page.evaluate(async () => { const h = (await import("/src/systems/tapTargeting.ts")).sceneHints; return { canEnter: h.canEnter, label: h.enterLabel }; });
const notice = (page) => store(page, "stores/chatStore", "useChatStore", (s) => s.notice);
const objectCount = (page) => store(page, "stores/worldStore", "useWorldStore", (s) => s.objects.size);

/** Press the button that uses whatever is in reach: the touch button on a phone, the key at a desk. */
async function press(page, inSpace = false) {
  if (touch) {
    const btn = await page.$("#touch-btn-enter");
    await btn.tap();
  } else {
    // A frame has to see the key go down. Software rendering at desktop size draws a frame
    // every few seconds on a slow machine, so hold it until two frames have passed.
    await page.keyboard.down(inSpace ? "KeyF" : "KeyC");
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
    await page.keyboard.up(inSpace ? "KeyF" : "KeyC");
  }
}
const buttonText = (page) => page.evaluate(() => { const b = document.querySelector("#touch-btn-enter"); return b ? { text: b.textContent, aria: b.getAttribute("aria-label"), off: b.classList.contains("touch-btn--off") } : null; });
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; }, sel);

const browser = await launch();
/** Open a link in the saved player's browser; if the app gave up on its session (slow machine), open it again. */
async function openAsPlayer(url) {
  for (let i = 0; ; i++) {
    const p = await open(browser, url, size, ctx);
    await ready(p);
    if (i >= 3 || (await session(p, 15000, 1).catch(() => null))) return p;
    await p.close();
  }
}

// ── 1. A plain visit starts out in space ──
// (A first-timer on any card lands in Firstlight, inside Origin: check-card-link.mjs and check-firstlight.mjs.
// A rig player has played before, and Origin's card would take them straight inside, so this one opens no card.)
let ctx = await browser.createBrowserContext();
let page = await open(browser, WEB, size, ctx);
await ready(page);
await sleep(2500);
check("a plain visit by someone who has played before: out in space", (await inWorld(page)) === null);

// ── 2. The portal is the door ──
await flyTo(page, 0, 0, 30);
await sleep(800);
check("far from the portal: nothing to enter", (await hints(page)).canEnter === false);
await flyTo(page, 0, 0, 4);
await waitFor(async () => (await hints(page)).canEnter, 8000);
check("at the portal: ENTER is offered", (await hints(page)).canEnter === true);
await press(page, true);
check("ENTER at the portal goes inside Origin", !!(await loaded(page, ORIGIN)));
await sleep(2500);
const fx = await fixtures(page);
const at = await me(page);
check("an arrival stands in front of the well", Math.abs(at.x) < 3 && at.z > 5 && at.z < 11, `(${at.x.toFixed(1)}, ${at.z.toFixed(1)})`);
check("an arrival is asked for nothing: nothing in reach, no sheet", (await origin(page, (s) => s.near)) === null && (await origin(page, (s) => s.talking)) === false && !(await page.$("#wellkeeper-sheet")));
check("the place is called Origin", await page.evaluate(() => /origin/i.test(document.body.innerText))); // the desktop chip shows it in capitals
const labels = await waitFor(() => page.evaluate(() => { const t = [...document.querySelectorAll(".origin-place-label")].map((e) => e.textContent); return t.length >= 4 ? t : null; }), 15000);
check("the four places are named", !!labels && ["The Mana Well", "The Wellkeeper", "The card portal", "Out to the stars"].every((n) => labels.some((t) => t.includes(n))), JSON.stringify(labels));
await shot(page, "1-arrived");

// The well is stone: walking at it stops at its rim
await standAt(page, fx.well.x, 0, fx.well.z + 4);
await page.evaluate(async () => { const { interiorController: c } = await import("/src/systems/InteriorController.ts"); c.state = { ...c.state, fx: 0, fz: -1, vz: -6 }; });
await sleep(1500);
const stopped = await me(page);
check("the well is not walked through", Math.hypot(stopped.x - fx.well.x, stopped.z - fx.well.z) > 1.2 || stopped.y > 0.5, `(${stopped.x.toFixed(1)}, ${stopped.y.toFixed(1)}, ${stopped.z.toFixed(1)})`);

// ── 3. The Wellkeeper ──
await standAt(page, fx.wellkeeper.x - 1.2, 0, fx.wellkeeper.z + 1.2);
await waitFor(async () => (await origin(page, (s) => s.near)) === "wellkeeper", 8000);
check("beside the Wellkeeper: he is in reach", (await origin(page, (s) => s.near)) === "wellkeeper");
check("…and still says nothing until asked", (await origin(page, (s) => s.talking)) === false);
if (touch) {
  await waitFor(async () => (await buttonText(page))?.text === "TALK", 6000);
  const b = await buttonText(page);
  check("the button says TALK", b?.text === "TALK" && /Wellkeeper/.test(b.aria ?? ""), JSON.stringify(b));
}
await shot(page, "2-wellkeeper");
await press(page);
await waitFor(() => page.$("#wellkeeper-sheet"), 8000);
check("talking opens his sheet", !!(await page.$("#wellkeeper-sheet")));
const lines = await page.evaluate(async () => {
  const want = (await import("/shared/origin-interior.ts")).WELLKEEPER_LINES;
  const got = [...document.querySelectorAll(".wellkeeper-line")].map((e) => e.textContent);
  return { same: want.length === got.length && want.every((l, i) => l === got[i]), got };
});
check("his lines are the fixed ones", lines.same, JSON.stringify(lines.got));
const sheet = await box(page, "#wellkeeper-sheet");
check("the sheet is inside the screen", !!sheet && sheet.left >= 0 && sheet.right <= sheet.vw && sheet.top >= 0 && sheet.bottom <= sheet.vh, JSON.stringify(sheet));
for (const sel of ["#wellkeeper-give", "#wellkeeper-close", "#wellkeeper-later", ".wellkeeper-link"]) {
  const b = await box(page, sel);
  check(`${sel} is at least 44 px and on screen`, !!b && b.w >= 44 && b.h >= 44 && b.top >= 0 && b.bottom <= b.vh && b.left >= 0 && b.right <= b.vw, JSON.stringify(b));
}
if (touch) {
  // The sheet stays clear of the thumbs: the stick and the action buttons
  const overlap = await page.evaluate(() => {
    const s = document.querySelector("#wellkeeper-sheet").getBoundingClientRect();
    const hit = [];
    for (const sel of [".touch-joystick-base", "#touch-btn-enter", "#touch-btn-jump", ".touch-dock"]) {
      const e = document.querySelector(sel);
      if (!e || e.offsetParent === null) continue;
      const r = e.getBoundingClientRect();
      if (r.width && r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top) hit.push(sel);
    }
    return hit;
  });
  check("the sheet covers neither the stick, the buttons nor the dock", overlap.length === 0, overlap.join(", "));
}
await shot(page, "3-sheet");
await (await page.$("#wellkeeper-later")).evaluate((e) => e.click());
await waitFor(async () => !(await page.$("#wellkeeper-sheet")), 5000);
check("Not now closes it", !(await page.$("#wellkeeper-sheet")));
await press(page);
await waitFor(() => page.$("#wellkeeper-give"), 8000);
await (await page.$("#wellkeeper-give")).evaluate((e) => e.click());
await waitFor(() => page.$("#donation-modal-close"), 15000);
check("Give to the well opens the giving sheet", !!(await page.$("#donation-modal-close")));
check("…and his own sheet steps aside", !(await page.$("#wellkeeper-sheet")));
await shot(page, "4-giving");
await (await page.$("#donation-modal-close")).evaluate((e) => e.click());
await sleep(500);
// Walking away ends a talk
await press(page);
await waitFor(() => page.$("#wellkeeper-sheet"), 8000);
await standAt(page, 0, 0, 8);
await waitFor(async () => !(await page.$("#wellkeeper-sheet")), 8000);
check("walking away from him closes the sheet", !(await page.$("#wellkeeper-sheet")));

// ── 4. The card portal, with no card yet ──
await standAt(page, fx.cardPortal.x - 1.5, 0, fx.cardPortal.z + 1.5);
await sleep(1500);
check("no card tapped: the card portal is sealed (nothing to enter)", (await hints(page)).canEnter === false && (await origin(page, (s) => s.near)) === null);
check("…and says how it opens", await page.evaluate(() => [...document.querySelectorAll(".origin-place-label")].some((e) => e.textContent.includes("Tap a card"))));

// ── 5. The door ──
await standAt(page, fx.door.x, 0, fx.door.z - 1.5);
await page.evaluate(async () => { const { interiorController: c } = await import("/src/systems/InteriorController.ts"); c.state = { ...c.state, fx: 0, fz: 1 }; c.prev = c.state; c.camSnap = true; }); // walked up to it, so facing it
await waitFor(async () => (await origin(page, (s) => s.near)) === "door", 8000);
if (touch) {
  await waitFor(async () => (await buttonText(page))?.text === "LEAVE", 6000);
  check("at the door the button says LEAVE", (await buttonText(page))?.text === "LEAVE");
}
await shot(page, "5-door");
await press(page);
await waitFor(async () => (await inWorld(page)) === null, 8000);
check("the door leads out to space", (await inWorld(page)) === null);
const dOut = await flightDist(page);
check("…beside the portal", dOut < 20, `(${dOut.toFixed(1)} u)`);

// ── 6. A world's card, then the card portal ──
// On a slow machine the app's 5 s wait for its session can run out and it carries on as a
// guest (seen on main too, 2026-12-28): load again until this browser has its player.
for (let i = 0; i < 4; i++) {
  await page.goto(WEB, { waitUntil: "domcontentloaded" });
  await ready(page);
  if (await session(page, 15000, 1).catch(() => null)) break;
}
const pid = await savedPlayer(page);
await ready(page);
const worldId = await plantWorld(page, "Card World");
await page.close();
page = await openAsPlayer(WEB + "w/" + worldId);
check("a world's card still lands inside its world", !!(await loaded(page, worldId)));
const last = await store(page, "lib/lastCard", "useLastCard", (s) => s.card);
check("that world is now the last card tapped", last?.id === worldId && last?.name === "Card World", JSON.stringify(last));
await page.close();

// ── 7. A returning player's Origin card lands inside, at the well ──
page = await openAsPlayer(WEB + "w/" + ORIGIN);
check("returning player, Origin card: lands inside Origin", !!(await loaded(page, ORIGIN)));
await sleep(2500);
const back = await me(page);
check("…in front of the well", Math.abs(back.x) < 3 && back.z > 5 && back.z < 11, `(${back.x.toFixed(1)}, ${back.z.toFixed(1)})`);
check("the address bar is back to /", (await page.evaluate(() => location.pathname)) === "/");
check("the Origin card did not replace the last card", (await store(page, "lib/lastCard", "useLastCard", (s) => s.card?.id)) === worldId);
check("the card portal names the world", !!(await waitFor(() => page.evaluate(() => [...document.querySelectorAll(".origin-place-label")].some((e) => e.textContent.includes("Card World"))), 10000)));

// ── 8. Origin is closed to everyone but its builders ──
const before = await objectCount(page);
const tryPlace = () => page.evaluate(async (pid) => {
  const held = await import("/src/stores/heldItemStore.ts");
  held.useHeldItemStore.getState().equip?.({ kind: "block", block: { id: "stone", name: "Stone", color: "#777777" } });
  if (!held.useHeldItemStore.getState().item) held.useHeldItemStore.setState({ item: { kind: "block", block: { id: "stone", name: "Stone", color: "#777777" } } });
  const id = held.placeEquippedItem(pid);
  held.useHeldItemStore.setState({ item: null });
  return id;
}, pid);
check("a saved player who is no builder: placing is refused in the app", (await tryPlace()) === null);
check("…with a notice that says why", /Origin is kept by Aweborn/.test((await notice(page)) ?? ""), String(await notice(page)));
await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().setSheet("library", true));
check("the Make sheet does not open there", (await store(page, "stores/sheetStore", "useSheetStore", (s) => s.sheet)) === null);
// Past the app: a write sent straight into the world's doc comes back
await page.evaluate(async (pid) => {
  const { placeBlock } = await import("/src/stores/worldStore.ts");
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  placeBlock(doc, { id: "stone", name: "Stone", color: "#777777" }, { x: 5, y: 0.5, z: 5 }, pid);
}, pid);
await sleep(2500);
check("a write sent anyway is taken back by the server", (await objectCount(page)) === before, `(${before} → ${await objectCount(page)})`);

check("the admin route refuses a wrong token", (await api(page, "/api/player/origin/builder", { token: "nope" })).status === 401);
const made = await api(page, "/api/player/origin/builder", { token: "dev-admin" });
check("the admin route names a builder of Origin", made.status === 200 && made.data.coCreators.includes(pid), JSON.stringify(made.data));
check("the ordinary builders route still refuses Origin", (await api(page, "/api/player/world/builders", { worldId: ORIGIN, add: pid })).status === 400);
await waitFor(() => universe(page, (s, pid) => (s.origin.coCreators ?? []).includes(pid), pid), 10000);
check("the app knows they build here now", await page.evaluate(async () => (await import("/src/lib/worldActor.ts")).closedToMe() === false));
const placed = await tryPlace();
await sleep(2500);
check("a builder's block holds", typeof placed === "string" && (await objectCount(page)) === before + 1, `(${before} → ${await objectCount(page)})`);
const down = await api(page, "/api/player/origin/builder", { token: "dev-admin", on: false });
check("…and they can step down", down.status === 200 && !down.data.coCreators.includes(pid));

// ── 9. Through the card portal ──
await standAt(page, fx.cardPortal.x - 1.5, 0, fx.cardPortal.z + 1.5);
await waitFor(async () => (await origin(page, (s) => s.near)) === "cardPortal", 8000);
check("with a card: the portal is open", (await hints(page)).canEnter === true && (await hints(page)).label === "ENTER");
await shot(page, "6-card-portal");
await press(page);
check("the card portal leads into the last card's world", !!(await loaded(page, worldId)));

const errors = page.errors.filter((e) => !/Failed to load resource|net::ERR|stripe|favicon|fonts\./i.test(e));
check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
