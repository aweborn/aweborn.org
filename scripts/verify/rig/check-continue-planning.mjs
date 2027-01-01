// The record of how a world was made is not a dead end for its maker (playtest 2027-01-01, item 1).
// Against the real server and app, with a planner conversation written straight into the rig's database
// (there is no gen AI in the rig: no turn is sent here, and the script fails if one is):
//  - the maker opens the record at the story stone: "Continue planning" is at the bottom, and the planner's
//    latest suggestions are buttons; a tap on one opens Make ▸ Plan with the conversation, the blueprint's
//    words and that answer in the input, not sent;
//  - the maker leaves the world and comes back: the Plan tab still has the conversation, and the input
//    and its send button are on screen;
//  - a visitor sees the same record with no button, and the suggestions as plain words.
//   scripts/verify/rig/up.sh && node scripts/verify/rig/check-continue-planning.mjs      (VP=phone for one size)
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launch, open, savedPlayer, session, api, store, plantWorld, enterWorld, waitFor, sleep, VIEWPORTS, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const sizes = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);
const SAID = "A quiet tea garden that floats at dusk.";
const REPLY = "A floating garden, then. I have put a tea house on the largest island. Should the islands drift, or hang still?";
const CHIPS = ["They drift slowly", "They hang still", "Add paper lanterns"];
const SESSION = "s-rig-continue";

const openRecord = async (page) => {
  await page.evaluate(async () => (await import("/src/stores/makingOfStore.ts")).openMakingOf());
  return waitFor(() => page.evaluate(() => document.querySelector("#making-of-panel")?.open === true && document.querySelectorAll(".making-of-bubble").length >= 2), 20000);
};
const box = (page, sel) => page.evaluate((sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r && r.width > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const plannerState = (page) => page.evaluate(() => ({
  open: Boolean(document.querySelector(".planner .planner-form")),
  turns: [...document.querySelectorAll(".planner .planner-turn p")].map((p) => p.textContent),
  chips: [...document.querySelectorAll(".planner .planner-chip")].map((b) => b.textContent),
  input: document.querySelector("#planner-input")?.value ?? null,
  record: document.querySelector("#making-of-panel")?.open === true,
}));
const leaveWorld = (page) => page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));

const browser = await launch();
try {
  const ctx = await browser.createBrowserContext();
  let page = await open(browser, undefined, "phone", ctx);
  const maker = await savedPlayer(page);
  const world = await plantWorld(page, "Tea Drift");
  check((await api(page, `/api/player/plan?worldId=${world}`)).status === 200, "the planner answers for the new world (its tables exist)");
  await page.close();

  // One conversation of the maker's, as the planner would have logged it: what they said, the reply with
  // three suggestions, and a manifest (the tester's screenshot ended on "manifested: N things began to take shape")
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(`${RIG_DIR}/universe.db`);
  const now = Date.now();
  db.prepare("INSERT INTO plan_sessions (id, player_id, world_id, version, blueprint, created_at, updated_at) VALUES (?, ?, ?, 1, NULL, ?, ?)").run(SESSION, maker, world, now, now);
  const ev = db.prepare("INSERT INTO plan_events (session_id, kind, model, cost_mana, version, payload, at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  ev.run(SESSION, "user", null, null, null, JSON.stringify({ message: SAID }), now);
  ev.run(SESSION, "turn", "anthropic/claude-opus", 1.2, 1, JSON.stringify({ reply: REPLY, chips: CHIPS }), now + 1);
  ev.run(SESSION, "manifest", null, null, 1, JSON.stringify({ version: 1, items: [{ key: "tea-house", jobId: "job-rig-1" }, { key: "lantern", jobId: "job-rig-2" }] }), now + 2);
  db.close();
  execFileSync(fileURLToPath(new URL("./up.sh", import.meta.url)), { env: { ...process.env, RIG_KEEP_DB: "1" }, stdio: "ignore" });

  for (const size of sizes) {
    const [vw, vh, touch] = VIEWPORTS[size];
    page = await open(browser, undefined, size, ctx);
    await session(page);
    let turnsSent = 0;
    page.on("request", (req) => { if (req.method() === "POST" && new URL(req.url()).pathname === "/api/player/plan") turnsSent++; });
    await enterWorld(page, world);
    await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
    check(await waitFor(() => store(page, "stores/plannerStore", "usePlannerStore", (s) => s.sessionId), 20000) === SESSION, `[${size}] the planner has the maker's conversation in hand on entering`);

    // ── The record, as its maker ──
    check(await openRecord(page), `[${size}] the record opens with the conversation`);
    // The sheet slides in; measure it at rest (this can take seconds where frames are slow)
    await waitFor(() => page.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector("#making-of-panel")).transform); return m.e === 0 && m.f === 0; }), 15000);
    const rec = await page.evaluate(() => ({
      text: document.querySelector("#making-of-panel").innerText,
      answers: [...document.querySelectorAll(".making-of-answer")].map((b) => ({ text: b.textContent, h: b.getBoundingClientRect().height })),
      pills: document.querySelectorAll(".making-of-chips li").length,
      inputs: document.querySelectorAll("#making-of-panel input, #making-of-panel textarea").length,
      notePx: parseFloat(getComputedStyle(document.querySelector(".making-of-foot-note")).fontSize),
      sideways: document.documentElement.scrollWidth > innerWidth,
    }));
    const sheet = await box(page, "#making-of-panel"), go = await box(page, "#making-of-continue");
    check(go && /Continue planning/.test(rec.text), `[${size}] "Continue planning" is in the record`);
    check(go && Math.round(go.h) >= 44 && go.l >= 0 && go.r <= vw + 0.5 && go.b <= vh + 0.5 && go.b <= sheet.b + 0.5, `[${size}] it is a ${Math.round(go?.w)}×${Math.round(go?.h)} px target inside the sheet and the screen`);
    if (touch && size !== "landscape") check(go.t >= vh * (2 / 3), `[${size}] it is in the bottom third, in the thumb's reach (${Math.round(go.t)} of ${vh})`);
    check(/This is the record\. To add to it, go on in the planner\./.test(rec.text) && rec.notePx >= 14, `[${size}] a line says this is the record and where to go on (${rec.notePx} px)`);
    check(rec.answers.length === CHIPS.length && rec.answers.every((a, i) => a.text === CHIPS[i] && Math.round(a.h) >= 44), `[${size}] the latest suggestions are ${rec.answers.length} buttons, each ≥ 44 px high`);
    check(rec.pills === 0 && !rec.sideways, `[${size}] no suggestion is drawn as a pill that isn't a button; nothing runs off the side`);
    await page.screenshot({ path: `${RIG_DIR}/continue-${size}-1-record.png` });

    // ── A suggestion leads to the planner with that answer, not sent ──
    await page.evaluate(() => document.querySelectorAll(".making-of-answer")[1].click());
    let p = await waitFor(async () => { const s = await plannerState(page); return s.open && !s.record && s.input === "They hang still" ? s : null; }, 20000);
    check(Boolean(p), `[${size}] a tap on a suggestion closes the record and opens Make ▸ Plan with "${CHIPS[1]}" in the input`);
    p ??= await plannerState(page);
    check(p.turns.length === 2 && p.turns[0] === SAID && p.turns[1] === REPLY, `[${size}] the planner shows the conversation (${p.turns.length} lines)`);
    check(CHIPS.every((c) => p.chips.includes(c)), `[${size}] and its suggestions are live there`);
    await sleep(800);
    const form = await box(page, ".planner-form"), send = await box(page, "#planner-send");
    check(form && send && form.b <= vh + 0.5 && form.t >= 0 && send.r <= vw + 0.5, `[${size}] the input and its send button are on screen (${Math.round(form?.t)} to ${Math.round(form?.b)} of ${vh})`);
    check(await page.evaluate(() => document.querySelector("#planner-send")?.disabled === false), `[${size}] send is ready for the player to press`);
    check(turnsSent === 0, `[${size}] nothing was sent to the planner: no mana is spent by the tap`);
    await page.screenshot({ path: `${RIG_DIR}/continue-${size}-2-planner.png` });

    // ── Leave the world and come back: the Plan tab still has it ──
    await page.evaluate(() => document.querySelector("#planner-close")?.click());
    await leaveWorld(page);
    await waitFor(() => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId === null), 15000);
    check((await store(page, "stores/plannerStore", "usePlannerStore", (s) => s.sessionId)) === null, `[${size}] out of the world the planner holds no conversation`);
    await enterWorld(page, world);
    check(await waitFor(() => store(page, "stores/plannerStore", "usePlannerStore", (s) => s.sessionId), 20000) === SESSION, `[${size}] back in the world it has the conversation again`);
    check(await openRecord(page), `[${size}] the record opens again`);
    await sleep(600);
    await page.evaluate(() => document.querySelector("#making-of-continue").click());
    p = await waitFor(async () => { const s = await plannerState(page); return s.open && !s.record && s.turns.length === 2 ? s : null; }, 20000);
    if (!p) console.log("     ", JSON.stringify(await plannerState(page)));
    check(Boolean(p) && p.turns[0] === SAID && p.turns[1] === REPLY, `[${size}] "Continue planning" opens Make ▸ Plan on that conversation`);
    check(p?.input === CHIPS[1], `[${size}] the answer that was not sent is still in the input ("${p?.input}")`);
    check(turnsSent === 0, `[${size}] still nothing sent`);
    await page.screenshot({ path: `${RIG_DIR}/continue-${size}-3-back.png` });
    await page.close();
  }

  // ── A visitor: the same record, nothing to tap ──
  const ctx2 = await browser.createBrowserContext();
  const visitor = await open(browser, undefined, "phone", ctx2);
  await savedPlayer(visitor);
  await enterWorld(visitor, world);
  check(await openRecord(visitor), "a visitor reads the record");
  await sleep(1200);
  const v = await visitor.evaluate(() => ({
    go: Boolean(document.querySelector("#making-of-continue")), buttons: document.querySelectorAll(".making-of-log button").length,
    offered: document.querySelector(".making-of-chips")?.textContent ?? "", border: getComputedStyle(document.querySelector(".making-of-chips")).borderTopStyle,
  }));
  check(!v.go && v.buttons === 0, "no \"Continue planning\" and no buttons for a visitor");
  check(v.offered === `It suggested: “${CHIPS[0]}” · “${CHIPS[1]}” · “${CHIPS[2]}”` && v.border === "none", `the suggestions are plain words: ${v.offered}`);
  await visitor.screenshot({ path: `${RIG_DIR}/continue-visitor.png` });
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
