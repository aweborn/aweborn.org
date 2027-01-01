// Sandbox rig: a guided first use of the making tools (Phase 11; shared/guides.ts), against the real server and app.
//
// A player who has done the required steps is shown Plant a world by the World teacher. The guide
// follows on from there: it asks an unsaved player to save first, sends them out of the door,
// has them fly and open Plant, says the step inside the Plant sheet while it is open, and ends
// when they stand in the world they planted. It is kept over a reload, it says goodbye once, and
// "I know this" puts a guide away; the teacher can begin it again.
//
//   RIG_N=4 scripts/verify/rig/up.sh && RIG_N=4 VP=phone node scripts/verify/rig/check-guides.mjs
//   VP = phone (default) | small | landscape | desktop
// Screenshots: /tmp/rig<N>/guides-<size>-<step>.png
import { launch, open, sleep, session, waitFor, standAt, store, RIG_DIR, WEB, SYNC } from "./browser.mjs";

const size = process.env.VP ?? "phone";
const touch = size !== "desktop";
const ORIGIN = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7"; // shared/crdt-schema.ts → ORIGIN_WORLD_ID
// shared/teachers.ts → TEACHERS
const T = { world: { x: -4.6, z: 18 }, terrain: { x: -4.6, z: 12 }, making: { x: 18, z: 11.5 }, games: { x: 18, z: 16.5 } };
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const ready = (page) => waitFor(() => page.$(touch ? ".touch-overlay" : ".canvas-container canvas"), 60000);
const shot = (page, step) => page.screenshot({ path: `${RIG_DIR}/guides-${size}-${step}.png` });
const view = (page) => store(page, "stores/progressStore", "useProgressStore", (s) => s.view && { xp: s.view.xp, chapter: s.view.chapter, requiredDone: s.view.requiredDone, taught: Object.keys(s.view.stats.taught ?? {}).sort().join(","), learned: Object.keys(s.view.stats.learned ?? {}).sort().join(",") });
const world = (page) => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId);
const sheet = (page) => store(page, "stores/sheetStore", "useSheetStore", (s) => s.sheet);
const origin = (page) => store(page, "stores/originStore", "useOriginStore", (s) => ({ near: s.near, nearTeacher: s.nearTeacher, talkingTo: s.talkingTo }));
const guide = (page) => store(page, "stores/guideStore", "useGuideStore", (s) => ({ tool: s.tool, step: s.step, begun: s.begun.join(","), ended: s.ended.join(","), finished: s.finished, home: s.home?.name ?? null }));
const kept = (page) => page.evaluate(() => localStorage.getItem("aweborn.guides"));
const card = (page) => page.evaluate(() => { const e = document.querySelector("#guide-card"); return e ? { guide: e.dataset.guide, step: e.dataset.step, count: e.querySelector(".tutorial-card__count")?.textContent ?? null, title: e.querySelector(".tutorial-card__title")?.textContent, line: e.querySelector(".tutorial-card__line")?.textContent ?? null } : null; });
const line = (page) => page.evaluate(() => { const e = document.querySelector("#guide-line"); return e ? { guide: e.dataset.guide, step: e.dataset.step, count: e.querySelector(".guide-line__count")?.textContent ?? null, title: e.querySelector(".guide-line__title")?.textContent, text: e.querySelector(".guide-line__text")?.textContent } : null; });
const cardIs = (page, tool, step, ms = 30000) => waitFor(async () => { const c = await card(page); return c?.guide === tool && c.step === step ? c : null; }, ms);
const text = (page, sel) => page.evaluate((sel) => document.querySelector(sel)?.textContent ?? null, sel);
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: e.offsetHeight, vw: innerWidth, vh: innerHeight }; }, sel);
const onScreen = (b) => !!b && b.left >= 0 && b.top >= 0 && b.right <= b.vw + 0.5 && b.bottom <= b.vh + 0.5;
const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const click = (page, sel) => page.evaluate((sel) => document.querySelector(sel).click(), sel);
/** Press the button that uses whatever is in reach: the touch button on a phone, the key at a desk (held until a frame has seen it). */
async function pressUse(page) {
  if (touch) return (await page.$("#touch-btn-enter")).tap();
  await page.keyboard.down("KeyC");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  await page.keyboard.up("KeyC");
}
const standBy = async (page, t) => { await standAt(page, t.x + (t.x < 0 ? 1.2 : -1.2), 0, t.z); };
/** Walk up to a teacher, talk, and press the sheet's main button (Show me, or Guide me). */
async function talkTo(page, id, button) {
  await standBy(page, T[id]);
  await waitFor(async () => (await origin(page)).nearTeacher === id, 15000);
  await pressUse(page);
  const opened = await waitFor(async () => (await page.evaluate(() => document.querySelector("#teacher-sheet")?.dataset.teacher)) === id, 15000);
  if (!opened) return false;
  if (button) { if (!(await waitFor(() => page.$(button), 8000))) return false; await click(page, button); }
  return true;
}
/** The guide's card on this screen: inside it, its buttons big enough to tap, clear of the controls that are drawn. */
async function cardFits(page, label, buttons) {
  // It steps aside for a level or chapter toast (five seconds; on a phone one can come late, after a sheet closes)
  await waitFor(async () => !!(await box(page, "#guide-card")) && (await page.evaluate(() => { const c = document.querySelector("#guide-card"); return getComputedStyle(c).visibility !== "hidden" && !document.querySelector("#progress-toast")?.children.length; })), 30000);
  const c = await box(page, "#guide-card");
  check(`${label}: the card is on screen`, onScreen(c), JSON.stringify(c));
  for (const sel of buttons) {
    const b = await box(page, sel);
    check(`${label}: ${sel} is on screen and at least 44 px tall`, onScreen(b) && b.h >= 44 && b.w >= 44, JSON.stringify(b));
  }
  const hits = [];
  for (const [k, sel] of Object.entries({ move: "#touch-stick-left", jump: "#touch-btn-brake", look: "#touch-stick-right", dock: ".touch-dock", use: "#touch-btn-enter", grab: "#touch-btn-grab", place: "#touch-btn-place", chips: ".hud-top-left", chipsRight: ".hud-top-right", radar: "#radar", target: "#hud-target-chip", thrust: "#touch-btn-thrust", held: "#held-item-bar", plant: "#plant-open", game: ".match-bar", makings: ".create-makings" })) if (overlap(c, await box(page, sel))) hits.push(k);
  check(`${label}: the card covers no control`, hits.length === 0, hits.join(","));
  const font = await page.evaluate(() => Math.min(...[...document.querySelectorAll("#guide-card .tutorial-card__line, #guide-card .tutorial-card__title, #guide-card button")].map((e) => parseFloat(getComputedStyle(e).fontSize))));
  check(`${label}: its words are 14 px or more`, font >= 14, `${font} px`);
  if (c) check(`${label}: the card takes under a quarter of the screen`, (c.w * c.h) / (c.vw * c.vh) < 0.25, `${Math.round((100 * c.w * c.h) / (c.vw * c.vh))}%`);
  check(`${label}: nothing is drawn over the card`, await page.evaluate(() => { const r = document.querySelector("#guide-card").getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + 12); return !!top && !!top.closest("#guide-card"); }));
}
/** The guide's strip inside an open sheet: in the sheet, readable, on nothing else. */
async function lineFits(page, label, inside, clearOf) {
  const l = await box(page, "#guide-line");
  const s = await box(page, inside);
  check(`${label}: the step is said inside the sheet`, !!l && !!s && l.left >= s.left - 0.5 && l.right <= s.right + 0.5 && l.top >= s.top - 0.5 && l.bottom <= s.bottom + 0.5 && onScreen(l), JSON.stringify({ l, s }));
  check(`${label}: the strip is a line across the sheet, not a column`, !!l && l.w >= 240 && l.h <= 110, JSON.stringify(l && { w: l.w, h: l.h }));
  const font = await page.evaluate(() => Math.min(...[...document.querySelectorAll("#guide-line .guide-line__title, #guide-line .guide-line__text")].map((e) => parseFloat(getComputedStyle(e).fontSize))));
  check(`${label}: its words are 14 px or more`, font >= 14, `${font} px`);
  const hits = [];
  for (const sel of clearOf) if (overlap(l, await box(page, sel))) hits.push(sel);
  check(`${label}: it lies on none of the sheet's own controls`, hits.length === 0, hits.join(","));
  check(`${label}: the card stands aside while the sheet is open`, !(await page.$("#guide-card")));
}

const browser = await launch();
const errors = [];
const page = await open(browser, WEB, size, await browser.createBrowserContext(), { firstTimer: true });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => { if (r.status() >= 400 && !/@fontsource/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
await ready(page);
await session(page, 40000, 5, { firstTimer: true });
await ready(page);

// ── 1. The required steps done (not skipped): the teachers have their tools to show ──
if (!(await waitFor(async () => (await world(page)) === ORIGIN, 40000)) && (await page.$("#tutorial-back"))) await click(page, "#tutorial-back");
check("a first-timer lands in Firstlight", !!(await waitFor(async () => (await world(page)) === ORIGIN, 40000)));
await page.evaluate(async (auth) => {
  await fetch(`${auth}/api/player/progress/report`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ skills: ["walk", "sprint", "jump", "place", "leave", "move"] }) });
  await (await import("/src/stores/progressStore.ts")).refreshProgress();
}, SYNC);
check("the required steps are done", !!(await waitFor(async () => (await view(page))?.requiredDone, 20000)), JSON.stringify(await view(page)));
await waitFor(async () => !(await page.$("#tutorial-card")), 15000);
await sleep(6500); // the chapter's toast
check("no guide before a teacher has shown anything", !(await page.$("#guide-card")) && (await guide(page)).tool === null && (await kept(page)) === null, JSON.stringify(await guide(page)));

// ── 2. The World teacher shows Plant: the guide begins, and an unsaved player is asked to save first ──
check("the World teacher shows Plant a world", await talkTo(page, "world", "#teacher-show"));
check("the guide has begun", !!(await waitFor(async () => (await guide(page)).begun === "plant", 15000)), JSON.stringify(await guide(page)));
check("it is kept in this browser", /"begun":\["plant"\]/.test((await kept(page)) ?? ""), await kept(page));
check("the card stands aside while the teacher speaks", !!(await page.$("#teacher-sheet")) && !(await page.$("#guide-card")));
await click(page, "#teacher-close");
let c = await cardIs(page, "plant", "save");
check("an unsaved player is asked to save first, with no step number", !!c && c.count === null && c.title === "Save your player first" && /Making needs a saved player/.test(c.line ?? ""), JSON.stringify(c));
check("…with the button that opens saving", (await text(page, "#guide-save")) === "Save your player");
await cardFits(page, "save", ["#guide-save", "#guide-skip"]);
await sleep(400);
await shot(page, "1-save");

// Saved the way a player saves (an e-mail code; the rig's server takes 123456), which loads the page again
const saved = await page.evaluate(async (email) => {
  const m = await import("/src/lib/player.ts");
  const sent = await m.sendEmailCode(email);
  return sent.ok ? m.verifyEmailCode(email, "123456") : sent;
}, `rig-guide-${Date.now()}@rig.test`);
check("the player is saved", saved.ok, JSON.stringify(saved));
await page.reload({ waitUntil: "domcontentloaded" });
await ready(page);
await waitFor(() => page.evaluate(async () => { const p = (await import("/src/lib/player.ts")).getPlayerSnapshot(); return p && !p.isGuest && !p.isAnonymous; }), 40000);

// ── 3. Out of the door ──
if ((await world(page)) !== ORIGIN) { // (a reload puts a player back where they were; if this machine lost that, go back in)
  await page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().enterWorld(id), ORIGIN);
  await waitFor(async () => (await world(page)) === ORIGIN, 30000);
}
c = await cardIs(page, "plant", "out", 60000);
check("after the reload the guide carries on: out to the stars, step 1 of 4", !!c && c.count === "1 / 4" && c.title === "Go out to the stars" && (touch ? /Walk to the door and tap LEAVE\.$/ : /Walk to the door and press \S+\.$/).test(c.line ?? ""), JSON.stringify(c));
check("no button on this step but the skip", !(await page.$("#guide-card .tutorial-card__back")) && (await text(page, "#guide-skip")) === "I know this");
await cardFits(page, "out", ["#guide-skip"]);
await sleep(400);
await shot(page, "2-out");
await standAt(page, 1.2, 0, 15);
await waitFor(async () => (await origin(page)).near === "door", 15000);
await pressUse(page);
check("the door leads out to space", !!(await waitFor(async () => (await world(page)) === null, 30000)), `in ${await world(page)}`);

// ── 4. In space: fly, open Plant ──
c = await cardIs(page, "plant", "spot");
check("in space: fly to a spot and open Plant, step 2 of 4", !!c && c.count === "2 / 4" && c.title === "Fly to a spot you like" && (touch ? /^Then tap Plant, at the bottom\.$/ : /^Then press \S+\.$/).test(c.line ?? ""), JSON.stringify(c));
await cardFits(page, "spot", ["#guide-skip"]);
await sleep(400);
await shot(page, "3-spot");
if (touch) await (await page.$("#touch-dock-plant")).tap(); else await click(page, "#plant-open");
check("Plant opens", !!(await waitFor(async () => (await sheet(page)) === "plant" && !!(await page.$(".plant-sheet")), 15000)), await sheet(page));
let l = await waitFor(async () => { const x = await line(page); return x?.step === "name" ? x : null; }, 15000);
check("the sheet itself now says the step: name your world, 3 of 4", !!l && l.guide === "plant" && l.count === "3 / 4" && l.title === "Name your world" && /Plant it here|plant it/.test(l.text ?? ""), JSON.stringify(l));
await waitFor(async () => { const b = await box(page, ".plant-sheet"); return b && b.bottom <= b.vh + 0.5; }, 20000); // the sheet rises into place
await lineFits(page, "name", ".plant-sheet", ["#plant-close", "#plant-name", "#plant-submit", ".plant-orb"]);
// (On a phone on its side the Plant sheet is taller than the screen and scrolls, with or without the strip)
const reach = (sel) => page.evaluate((sel) => { document.querySelector(sel).scrollIntoView({ block: "nearest" }); const r = document.querySelector(sel).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 0.5; }, sel);
check("name: the sheet's own button is on screen" + (size === "landscape" ? " once the sheet is scrolled" : ""), size === "landscape" ? await reach("#plant-submit") : onScreen(await box(page, "#plant-submit")), JSON.stringify(await box(page, "#plant-submit")));
await sleep(400);
await shot(page, "4-name");
await page.type("#plant-name", "Guide Hollow");
await click(page, "#plant-submit");
check("the world is planted, and the ladder ticks it", !!(await waitFor(async () => /world/.test((await view(page))?.learned ?? ""), 30000)), JSON.stringify(await view(page)));
l = await waitFor(async () => { const x = await line(page); return x?.step === "enter" ? x : null; }, 15000);
check("the sheet says: step inside, 4 of 4", !!l && l.count === "4 / 4" && l.title === "Step inside your world", JSON.stringify(l));
await page.evaluate(() => { document.querySelector(".plant-sheet").scrollTop = 0; }); // (scrolled above, on a short screen, to reach the button)
await lineFits(page, "enter", ".plant-sheet", ["#plant-close", "#plant-enter", "#plant-done", "#plant-share"]);
check("enter: the sheet's way in is on screen" + (size === "landscape" ? " once the sheet is scrolled" : ""), size === "landscape" ? await reach("#plant-enter") : onScreen(await box(page, "#plant-enter")), JSON.stringify(await box(page, "#plant-enter")));
await sleep(400);
await shot(page, "5-planted");

// ── 5. "Keep flying": the card offers the way in, and the guide ends inside ──
await click(page, "#plant-done");
c = await cardIs(page, "plant", "enter");
check("with the sheet closed the card says the same step", !!c && c.count === "4 / 4" && c.title === "Step inside your world", JSON.stringify(c));
check("…and offers to take them to their world, by its name", (await text(page, "#guide-go")) === "Take me to Guide Hollow", await text(page, "#guide-go"));
await cardFits(page, "enter", ["#guide-go", "#guide-skip"]);
await sleep(400);
await shot(page, "6-enter");
await click(page, "#guide-go");
const mine = await waitFor(async () => { const w = await world(page); return w && w !== ORIGIN ? w : null; }, 40000);
check("it puts them inside the world they planted", !!mine, String(mine));
c = await cardIs(page, "plant", "done", 40000);
check("the guide says goodbye once: this world is yours", !!c && c.title === "This world is yours" && c.count === null && /Open Make to build in it\.$/.test(c.line ?? ""), JSON.stringify(c));
check("the guide is ended, and kept as ended", (await guide(page)).ended === "plant" && /"ended":\["plant"\]/.test((await kept(page)) ?? ""), await kept(page));
await cardFits(page, "done", ["#guide-close"]);
await sleep(400);
await shot(page, "7-done");
await click(page, "#guide-close");
check("Close closes it, and no guide is left", !!(await waitFor(async () => !(await page.$("#guide-card")), 8000)) && (await guide(page)).tool === null);

// ── 6. A second teacher: the guide for Plan starts where the World guide ended; "I know this" puts it away ──
await page.evaluate(async () => (await import("/src/systems/firstlight.ts")).goToTeacher((await import("/shared/teachers.ts")).TEACHERS.terrain));
check("back in Firstlight, at the Terrain teacher", !!(await waitFor(async () => (await world(page)) === ORIGIN && (await origin(page)).nearTeacher === "terrain", 40000)), JSON.stringify(await origin(page)));
check("nothing of the ended guide comes back", !(await page.$("#guide-card")));
await waitFor(async () => !(await page.evaluate(async () => (await import("/src/systems/TeleportSystem.ts")).useTeleportStore.getState().notice)), 15000);
check("the Terrain teacher shows Plan", await talkTo(page, "terrain", "#teacher-show"));
await waitFor(async () => (await guide(page)).begun === "plant,plan", 15000);
check("a saved player is not offered saving on the sheet", !(await page.$("#teacher-save")));
await click(page, "#teacher-close");
c = await cardIs(page, "plan", "home");
check("Plan's guide: step inside your world, 1 of 4", !!c && c.count === "1 / 4" && c.title === "Step inside your world" && (await text(page, "#guide-go")) === "Take me to Guide Hollow", JSON.stringify(c));
await cardFits(page, "home", ["#guide-go", "#guide-skip"]);
await sleep(400);
await shot(page, "8-plan-home");
await click(page, "#guide-skip");
check("“I know this” puts the guide away, without a goodbye", !!(await waitFor(async () => !(await page.$("#guide-card")), 8000)) && (await guide(page)).ended === "plant,plan" && (await guide(page)).finished === null, JSON.stringify(await guide(page)));
check("Plan stays open", (await page.evaluate(async () => (await import("/src/stores/progressStore.ts")).toolLockNow("plan"))) === null);
// The teacher can begin it again
check("the Terrain teacher now offers to guide", await talkTo(page, "terrain", null) && !!(await waitFor(() => page.$("#teacher-guide"), 8000)) && (await text(page, "#teacher-guide")) === "Guide me");
const g = await box(page, "#teacher-guide");
check("“Guide me” is on screen and at least 44 px tall", onScreen(g) && g.h >= 44, JSON.stringify(g));
await sleep(400);
await shot(page, "9-guide-me");
await click(page, "#teacher-guide");
check("“Guide me” closes the sheet and the guide is back", !!(await waitFor(async () => !(await page.$("#teacher-sheet")), 8000)) && !!(await cardIs(page, "plan", "home")), JSON.stringify(await guide(page)));
await click(page, "#guide-go");
check("“Take me to …” works from inside Origin", !!(await waitFor(async () => (await world(page)) === mine, 40000)), `in ${await world(page)}`);
c = await cardIs(page, "plan", "open", 40000);
check("inside their world: open Plan, 2 of 4", !!c && c.count === "2 / 4" && c.title === "Open Plan" && (touch ? /^Tap Make at the bottom, then Plan\.$/ : /^Press \S+\.$/).test(c.line ?? ""), JSON.stringify(c));
await cardFits(page, "open", ["#guide-skip"]);
await sleep(400);
await shot(page, "10-plan-open");

// ── 7. Plan, in their own world: open it, describe the land, shape it ──
// (The planner is a model and the rig has none: its one route is played here. The sheet, the plan's ghost,
// shaping the terrain and the ladder's tick are real.)
const cors = (req) => ({ "Access-Control-Allow-Origin": req.headers().origin ?? "*", "Access-Control-Allow-Credentials": "true" });
const json = (req, body) => req.respond({ status: 200, contentType: "application/json", headers: cors(req), body: JSON.stringify(body) });
const blueprint = {
  id: "bp-guide", version: 1, worldId: mine, name: "Guide Hollow",
  style: { artDirection: "rolling hills with a lake", palette: ["#335533", "#88aa66", "#99ccee"], lighting: "day" },
  terrain: { kind: "voxel", size: [64, 32, 64], seed: 1, blocks: [{ id: "grass", name: "Grass", color: "#55aa55" }], features: [{ type: "plateau", at: [32, 0, 32], radius: 20, height: 2, block: "grass" }] },
  assets: [], estimate: { items: [], planner: 3, total: 3 },
};
let polls = 0, finishMaking = false;
await page.setRequestInterception(true);
page.on("request", (req) => {
  const u = new URL(req.url());
  const plan = u.pathname === "/api/player/plan" && req.method() !== "GET";
  const make = u.pathname.startsWith("/api/player/create");
  if (!plan && !make && !(req.method() === "OPTIONS" && u.pathname.startsWith("/api/player/plan"))) return req.continue();
  if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: { ...cors(req), "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET,POST" } });
  if (plan) return json(req, { sessionId: "s-guide", reply: "Rolling hills with a lake in the middle. Here is the plan.", chips: [], blueprint, model: "rig", mana: 3 });
  if (u.pathname === "/api/player/create") return json(req, { jobId: "job-guide" });
  polls++;
  return json(req, finishMaking ? { status: "complete", kind: "model", progress: 100, asset: "rig/no-such-model-guide.glb" } : { status: "processing", kind: "model", progress: 40 });
});
/** Open a making sheet the way this size does: Make and its tab on a phone, the tool's own button at a desk. */
async function openTool(tool, deskButton) {
  if (touch) {
    await (await page.$("#touch-dock-make")).tap();
    if (!(await waitFor(() => page.$(`#make-tab-${tool}`), 15000))) return false;
    const lib = await line(page);
    check(`${tool}: Make opens the Library, which says which tab to tap`, lib?.step === "open" && lib.guide === tool && lib.text === `Tap ${tool === "plan" ? "Plan" : tool === "create" ? "Create" : "Game"} in the row above.`, JSON.stringify(lib));
    if (tool === "plan") { await lineFits(page, "library", "#library-panel", [".make-tabs", "#library-panel .planner-close"]); await sleep(400); await shot(page, "11-library"); }
    await click(page, `#make-tab-${tool}`);
  } else {
    if (!(await waitFor(() => page.$(deskButton), 15000))) return false;
    await click(page, deskButton);
  }
  return !!(await waitFor(async () => (await sheet(page)) === tool, 15000));
}
const lineIs = (tool, step, ms = 20000) => waitFor(async () => { const x = await line(page); return x?.guide === tool && x.step === step ? x : null; }, ms);

check("Plan opens", await openTool("plan", "#planner-open"));
l = await lineIs("plan", "describe");
check("the Plan sheet says: describe the land, 3 of 4", !!l && l.count === "3 / 4" && l.title === "Describe the land you want" && /rolling hills with a lake/.test(l.text ?? ""), JSON.stringify(l));
await sleep(600);
await lineFits(page, "describe", ".planner", ["#planner-close", "#planner-input", "#planner-send", ".planner .make-tabs", ".planner-head"]);
check("describe: the field and its button are on screen", onScreen(await box(page, "#planner-input")) && onScreen(await box(page, "#planner-send")));
await shot(page, "12-plan-describe");
await page.type("#planner-input", "rolling hills with a lake in the middle");
await click(page, "#planner-send");
l = await lineIs("plan", "build");
check("with a plan made the sheet says: now shape the land, 4 of 4", !!l && l.count === "4 / 4" && l.title === "Now shape the land" && /Shape terrain/.test(l.text ?? ""), JSON.stringify(l));
await sleep(600);
await lineFits(page, "build", ".planner", ["#planner-close", "#planner-input", "#planner-send", "#planner-terrain", "#planner-manifest", ".planner .make-tabs", ".planner-head"]);
check("build: Shape terrain is on screen and says so", onScreen(await box(page, "#planner-terrain")) && (await text(page, "#planner-terrain")) === "Shape terrain", await text(page, "#planner-terrain"));
await shot(page, "13-plan-build");
await click(page, "#planner-terrain");
check("shaping the land ticks the ladder's step", !!(await waitFor(async () => /terrain/.test((await view(page))?.learned ?? ""), 30000)), JSON.stringify(await view(page)));
check("Plan's guide is ended, and the sheet says no more", !!(await waitFor(async () => (await guide(page)).ended === "plant,plan" && !(await page.$("#guide-line")), 10000)), JSON.stringify(await guide(page)));
await click(page, "#planner-close");
c = await cardIs(page, "plan", "done");
check("with the sheet closed the guide says goodbye once: the land is shaped", !!c && c.title === "The land is shaped", JSON.stringify(c));
await cardFits(page, "plan done", ["#guide-close"]);
await sleep(400);
await shot(page, "14-plan-done");
await click(page, "#guide-close");

// ── 8. Create: the Making teacher, back to their world, describe one thing, wait for it ──
const toTeacher = (id) => page.evaluate(async (id) => (await import("/src/systems/firstlight.ts")).goToTeacher((await import("/shared/teachers.ts")).TEACHERS[id]), id);
async function shownBy(id) {
  await toTeacher(id);
  if (!(await waitFor(async () => (await world(page)) === ORIGIN && (await origin(page)).nearTeacher === id, 40000))) return false;
  await waitFor(async () => !(await page.evaluate(async () => (await import("/src/systems/TeleportSystem.ts")).useTeleportStore.getState().notice)), 15000);
  if (!(await talkTo(page, id, "#teacher-show"))) return false;
  await waitFor(async () => (await page.evaluate(() => document.querySelector("#teacher-sheet")?.dataset.state)) === "shown", 15000);
  await click(page, "#teacher-close");
  return true;
}
async function goHome(tool) {
  if (!(await cardIs(page, tool, "home"))) return false;
  await click(page, "#guide-go");
  return !!(await waitFor(async () => (await world(page)) === mine, 40000)) && !!(await cardIs(page, tool, "open", 40000));
}
check("the Making teacher shows Create", await shownBy("making"));
check("Create's guide leads back into their world, and says to open Create", await goHome("create"), JSON.stringify(await card(page)));
c = await card(page);
check("open Create, 2 of 4", c?.count === "2 / 4" && c.title === "Open Create" && (touch ? /^Tap Make at the bottom, then Create\.$/ : /^Press \S+\.$/).test(c.line ?? ""), JSON.stringify(c));
check("Create opens", await openTool("create", "#create-open"));
l = await lineIs("create", "describe");
check("the Create sheet says: describe one thing, 3 of 4", !!l && l.count === "3 / 4" && l.title === "Describe one thing" && /a small stone lantern/.test(l.text ?? ""), JSON.stringify(l));
await sleep(600);
await lineFits(page, "create describe", ".create-panel", ["#create-prompt", "#create-submit", ".create-panel .make-tabs", ".make-kinds"]);
check("create describe: the field and its button are on screen", onScreen(await box(page, "#create-prompt")) && onScreen(await box(page, "#create-submit")));
if (touch) {
  const hits = [];
  for (const sel of ["#touch-stick-left", "#touch-stick-right", "#touch-btn-brake", "#touch-btn-enter", ".touch-dock"]) if (overlap(await box(page, "#guide-line"), await box(page, sel))) hits.push(sel);
  check("create describe: the strip covers no control", hits.length === 0, hits.join(","));
}
await shot(page, "15-create-describe");
await page.click("#create-prompt");
await page.type("#create-prompt", "a small stone lantern");
await click(page, "#create-submit");
check("the making is on its way", !!(await waitFor(async () => (await store(page, "stores/guideStore", "useGuideStore", (s) => s.making)) === true, 20000)));
// (Sending closes the Create sheet on some sizes and leaves it open on others: the step is said wherever it is)
const waiting = await waitFor(async () => { const x = (await line(page)) ?? (await card(page)); return x?.guide === "create" && x.step === "wait" ? x : null; }, 20000);
check("while it is made the guide says so, 4 of 4", !!waiting && waiting.count === "4 / 4" && waiting.title === "It is being made", JSON.stringify(waiting));
if ((await sheet(page)) === "create") { await sleep(600); await lineFits(page, "wait", ".create-panel", ["#create-prompt", "#create-submit", ".create-panel .make-tabs"]); await shot(page, "16-create-wait-sheet"); await page.evaluate(async () => (await import("/src/stores/sheetStore.ts")).useSheetStore.getState().close()); }
c = await cardIs(page, "create", "wait");
check("with the sheet closed the card says it too", !!c && /appears in front of you\. You can walk about until then\.$/.test(c.line ?? ""), JSON.stringify(c));
await cardFits(page, "wait", ["#guide-skip"]);
await sleep(400);
await shot(page, "17-create-wait");
finishMaking = true;
check("the made thing is placed in the world", !!(await waitFor(() => page.evaluate(async () => [...(await import("/src/stores/worldStore.ts")).useWorldStore.getState().liveObjects.values()].some((o) => o.type === "model")), 30000)), `polls ${polls}`);
check("with nothing being made and the step not ticked, the guide goes back to opening Create", !!(await cardIs(page, "create", "open", 15000)), JSON.stringify(await card(page)));
// The ladder's "made an object" is the server's own to tick, when its maker finishes a model: the rig has no maker,
// so that tick is played here, into the app's copy of the ladder
await page.evaluate(async () => { const m = await import("/src/stores/progressStore.ts"); const v = m.useProgressStore.getState().view; m.useProgressStore.setState({ view: { ...v, stats: { ...v.stats, learned: { ...v.stats.learned, mesh: true } } } }); });
c = await cardIs(page, "create", "done");
check("once the ladder has the object, the guide says goodbye: you made something", !!c && c.title === "You made something", JSON.stringify(c));
await cardFits(page, "create done", ["#guide-close"]);
await click(page, "#guide-close");

// ── 9. Games: the Games teacher, back to their world, the Game tab, save ──
check("the Games teacher shows Games", await shownBy("games"));
check("the Games guide leads back into their world, and says to open Game", await goHome("game"), JSON.stringify(await card(page)));
c = await card(page);
check("open Game, 2 of 3", c?.count === "2 / 3" && c.title === "Open Game" && (touch ? /^Tap Make at the bottom, then Game\.$/ : /^Click Game/.test(c.line ?? "")), JSON.stringify(c));
await cardFits(page, "game open", ["#guide-skip"]);
await sleep(400);
await shot(page, "18-game-open");
check("Game opens", await openTool("game", "#game-open"));
l = await lineIs("game", "setup");
check("the Game tab says: set up a game and save it, 3 of 3", !!l && l.count === "3 / 3" && l.title === "Set up a game and save it" && /Save game/.test(l.text ?? ""), JSON.stringify(l));
await waitFor(() => page.$("#game-save"), 20000);
await sleep(600);
await lineFits(page, "setup", "#game-body", ["#game-close", "#game-save", "#game-checklist", "#game-panel .make-tabs", ".game-subtabs"]);
const strip = await box(page, "#guide-line"), body = await box(page, "#game-body");
check("setup: the strip has the sheet's full width", !!strip && !!body && strip.w >= body.w - 24, JSON.stringify({ strip: strip?.w, body: body?.w }));
check("setup: Save game is on screen", onScreen(await box(page, "#game-save")), JSON.stringify(await box(page, "#game-save")));
await shot(page, "19-game-setup");
await click(page, "#game-save");
const gameSaved = await waitFor(() => store(page, "stores/worldStore", "useWorldStore", (s) => !!s.meta?.game), 30000);
check("the game is saved in their world", !!gameSaved, gameSaved ? "" : JSON.stringify({ in: await world(page), mine, meta: await store(page, "stores/worldStore", "useWorldStore", (s) => ({ loaded: s.loaded, keys: Object.keys(s.meta ?? {}) })), panel: await page.evaluate(() => ({ save: document.querySelector("#game-save")?.textContent, status: document.querySelector(".game-status")?.textContent, error: document.querySelector(".game-error")?.textContent ?? null })), errors: errors.slice(-4) }));
check("the Games guide is ended", !!(await waitFor(async () => (await guide(page)).ended === "plant,plan,create,game", 10000)), JSON.stringify(await guide(page)));
await click(page, "#game-close");
c = await cardIs(page, "game", "done");
check("…and says goodbye once: your world holds a game", !!c && c.title === "Your world holds a game", JSON.stringify(c));
await cardFits(page, "game done", ["#guide-close"]);
await sleep(400);
await shot(page, "20-game-done");
await click(page, "#guide-close");

// ── 10. It is kept ──
await page.reload({ waitUntil: "domcontentloaded" });
await ready(page);
await waitFor(async () => !!(await view(page)), 60000);
await sleep(3000);
check("after a reload every guide is still ended and no card comes back", (await guide(page)).ended === "plant,plan,create,game" && (await guide(page)).tool === null && !(await page.$("#guide-card")), JSON.stringify(await guide(page)));

// ── 11. The session's record says how far each guide got ──
// The page that was just left sent its record on the way out: Plan, Create and Games were finished in it.
{
  const { DatabaseSync } = await import("node:sqlite");
  const { RIG_DIR } = await import("./browser.mjs");
  const top = () => {
    const db = new DatabaseSync(process.env.DB_PATH ?? `${RIG_DIR}/universe.db`, { readOnly: true });
    try { return db.prepare("SELECT MAX(g_plant) AS plant, MAX(g_plan) AS plan, MAX(g_create) AS \"create\", MAX(g_game) AS game FROM play_sessions").get(); } finally { db.close(); }
  };
  const g = await waitFor(() => { const r = top(); return r.plan === 6 && r.create === 6 && r.game === 5 ? r : null; }, 20000);
  check("the session records hold each guide's furthest step: finished is one past the last (plant 6, plan 6, create 6, game 5)", !!g && g.plant === 6, JSON.stringify(top()));
}

const real = errors.filter((e) => !/no-such-model-guide/.test(e));
check("no page errors and no failed requests", real.length === 0, real.slice(0, 5).join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
