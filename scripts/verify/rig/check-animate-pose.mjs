// Animate asked of a model that stands in a pose (playtest 2027-01-01, item 2): the Life sheet says what
// would happen before anything is spent, and offers to make it again standing ready and animate that,
// or to animate it as it is. The server's two routes are faked (no gen AI in the sandbox) and the script
// does to the world what the server would (swap the model in, keep the first, switch it to animated);
// the server's own side is tested in server/sync-service/src/minds.test.ts. The player, the world, the
// placed model, the sheet and "Undo animation" are real.
//   scripts/verify/rig/up.sh && node scripts/verify/rig/check-animate-pose.mjs      (VP=phone for one size)
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, enterWorld, VIEWPORTS, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const cors = (req) => ({ "Access-Control-Allow-Origin": req.headers().origin ?? "*", "Access-Control-Allow-Credentials": "true" });
const json = (req, status, body) => req.respond({ status, contentType: "application/json", headers: cors(req), body: JSON.stringify(body) });
const sizes = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);
const FIRST = "a".repeat(64) + ".glb", REMADE = "e".repeat(64) + ".glb", RIGGED = "f".repeat(64) + ".glb";
const POSED = "This one was made in a pose. A skeleton is fitted to the shape as it stands, so its arms and legs would stretch and fold when it moves. It can be made again from the same words, standing with its arms out, and animated from there. The new one won’t look exactly the same; Undo brings this one back.";

const obj = (page, id) => page.evaluate(async (id) => {
  const o = (await import("/src/stores/worldStore.ts")).useWorldStore.getState().objects.get(id);
  return o ? { asset: o.asset, stillAsset: o.stillAsset ?? null, life: o.life ?? null } : null;
}, id);
/** What the server does to the object when a job lands. */
const serverSets = (page, id, fields) => page.evaluate(async (id, fields) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  const m = doc.getMap("objects").get(id);
  doc.transact(() => { for (const [k, v] of Object.entries(fields)) m.set(k, v); });
}, id, fields);
const placeModel = (page, words) => page.evaluate(async (asset, words) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  const me = (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId;
  return (await import("/src/stores/worldStore.ts")).placeModel(doc, asset, words, { x: 0, y: 0.9, z: 4 }, me, { scale: 1.8 });
}, FIRST, words);
const openLife = async (page, id) => {
  await page.evaluate(async (id) => (await import("/src/stores/lifeStore.ts")).openLife(id), id);
  return waitFor(() => page.evaluate(() => document.querySelector("#life-panel")?.open === true && Boolean(document.querySelector("#life-animate"))), 20000);
};
const closeLife = (page) => page.evaluate(async () => (await import("/src/stores/lifeStore.ts")).closeLife());
const tap = (page, sel) => page.evaluate((sel) => { const el = document.querySelector(sel); el.scrollIntoView({ block: "center" }); el.click(); }, sel);
const text = (page, sel) => page.evaluate((sel) => document.querySelector(sel)?.textContent ?? null, sel);

const browser = await launch();
try {
  for (const size of sizes) {
    const [vw, vh] = VIEWPORTS[size];
    const ctx = await browser.createBrowserContext();
    const page = await open(browser, undefined, size, ctx);
    await savedPlayer(page);
    const world = await plantWorld(page, "Pose Hall");
    // The faked server: what it is asked, and what it answers next
    const asks = [];
    const jobs = { rm1: { status: "processing", progress: 40 }, rig1: { status: "processing", progress: 10 }, rig2: { status: "processing", progress: 10 } };
    let words = true;
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const u = new URL(req.url());
      const animate = u.pathname === "/api/player/animate", job = u.pathname.match(/^\/api\/player\/create\/(\w+)$/);
      if (!animate && !job) return req.continue();
      if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: { ...cors(req), "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET,POST" } });
      if (job) return json(req, 200, { kind: "model", ...jobs[job[1]] });
      const ask = JSON.parse(req.postData() ?? "{}");
      asks.push(ask);
      if (ask.follow) return json(req, 200, { jobId: "rig1", stage: "rig", already: true });
      if (ask.remake) return json(req, 200, { jobId: "rm1", stage: "remake", estimate: 110 });
      if (ask.force) return json(req, 200, { jobId: "rig2", stage: "rig", estimate: 50 });
      return json(req, 422, { error: "posed", what: "a maid holding a tray", message: POSED, ...(words ? { remakeEstimate: 110 } : {}) });
    });
    await enterWorld(page, world);
    await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());

    // ── Animate is asked of a posed model: told first, nothing spent ──
    const id = await placeModel(page, "a maid holding a tray of cakes");
    await waitFor(() => obj(page, id), 10000);
    check(await openLife(page, id), `[${size}] the Life sheet opens on the model`);
    await tap(page, "#life-animate");
    check(Boolean(await waitFor(() => page.$("#life-posed"), 15000)), `[${size}] Animate on a posed model: the sheet says so instead of rigging it`);
    await page.evaluate(() => document.querySelector("#life-posed").scrollIntoView({ block: "center" }));
    await sleep(1200);
    const m = await page.evaluate(() => {
      const box = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; };
      return {
        note: document.querySelector("#life-posed .life-note").textContent, notePx: parseFloat(getComputedStyle(document.querySelector("#life-posed .life-note")).fontSize),
        remake: box("#life-remake"), remakeText: document.querySelector("#life-remake")?.textContent, anyway: box("#life-animate-anyway"), anywayText: document.querySelector("#life-animate-anyway")?.textContent,
        sheet: box("#life-panel"), sideways: document.documentElement.scrollWidth > innerWidth,
      };
    });
    check(m.note === POSED && m.notePx >= 14, `[${size}] it says what would happen and that Undo brings this one back (${m.notePx} px)`);
    check(m.remakeText === "Make it again, then animate · holds up to 110 mana", `[${size}] the first way on names its mana before it is spent: "${m.remakeText}"`);
    check(m.anywayText === "Animate it as it is · holds up to 50 mana", `[${size}] the second way on names its mana too: "${m.anywayText}"`);
    const inView = (b) => b && Math.round(b.h) >= 44 && b.l >= m.sheet.l - 0.5 && b.r <= m.sheet.r + 0.5 && b.l >= 0 && b.r <= vw + 0.5 && b.t >= 0 && b.b <= vh + 0.5;
    check(inView(m.remake) && inView(m.anyway) && Math.round(m.anyway.t - m.remake.b) >= 8, `[${size}] both buttons are ≥ 44 px targets, on screen, 8 px or more apart (${Math.round(m.remake?.w)}×${Math.round(m.remake?.h)}, ${Math.round(m.anyway?.w)}×${Math.round(m.anyway?.h)}, gap ${m.anyway && m.remake ? (m.anyway.t - m.remake.b).toFixed(2) : "?"}, sheet ${Math.round(m.sheet.l)}-${Math.round(m.sheet.r)}, buttons ${Math.round(m.remake?.l)}-${Math.round(m.remake?.r)} t ${Math.round(m.remake?.t)} b ${Math.round(m.anyway?.b)})`);
    check(!m.sideways, `[${size}] nothing runs off the side`);
    check(asks.length === 1 && !asks[0].force && !asks[0].remake, `[${size}] one ask so far, and it started nothing`);
    check((await obj(page, id)).asset === FIRST, `[${size}] the model is untouched`);
    await page.screenshot({ path: `${RIG_DIR}/animate-pose-${size}-1-told.png` });

    // ── Make it again, then animate ──
    await tap(page, "#life-remake");
    check(Boolean(await waitFor(async () => /Making it again, standing ready… 40%/.test((await text(page, ".life-progress")) ?? ""), 20000)), `[${size}] "Make it again": the sheet shows the new model being made (${await text(page, ".life-progress")})`);
    check(asks.at(-1).remake === true && asks.at(-1).objectId === id, `[${size}] the ask was for a remake of this model`);
    await page.screenshot({ path: `${RIG_DIR}/animate-pose-${size}-2-remaking.png` });
    await serverSets(page, id, { asset: REMADE, stillAsset: FIRST }); // the server puts the new model in, keeping the first
    jobs.rm1 = { status: "complete", progress: 100, asset: REMADE };
    check(Boolean(await waitFor(async () => /Rigging… 10%/.test((await text(page, ".life-progress")) ?? ""), 20000)), `[${size}] when the new model lands the sheet follows its rig (${await text(page, ".life-progress")})`);
    check(asks.at(-1).follow === true, `[${size}] it asked which job to follow, and started nothing itself`);
    await serverSets(page, id, { asset: RIGGED, life: { mode: "animated", gait: "calm", pace: 1, roam: 0 } }); // the rig lands
    jobs.rig1 = { status: "complete", progress: 100, asset: RIGGED };
    check(Boolean(await waitFor(() => page.$("#life-undo-animate"), 20000)), `[${size}] the rig lands: the sheet says Animated and offers Undo`);
    await tap(page, "#life-undo-animate");
    const back = await waitFor(async () => { const o = await obj(page, id); return o.asset === FIRST ? o : null; }, 10000);
    check(Boolean(back) && back.stillAsset === null && back.life?.mode !== "animated", `[${size}] Undo brings back the model the player had, not the remade one`);
    await closeLife(page);

    // ── Animate it as it is ──
    const id2 = await placeModel(page, "a knight kneeling");
    await waitFor(() => obj(page, id2), 10000);
    await openLife(page, id2);
    await tap(page, "#life-animate");
    await waitFor(() => page.$("#life-animate-anyway"), 15000);
    await tap(page, "#life-animate-anyway");
    check(Boolean(await waitFor(async () => /Rigging… 10%/.test((await text(page, ".life-progress")) ?? ""), 20000)) && asks.at(-1).force === true && asks.at(-1).objectId === id2, `[${size}] "Animate it as it is" rigs the model as it stands, at the player's word`);
    await closeLife(page);

    // ── A model with no words: no remake is offered ──
    words = false;
    const id3 = await placeModel(page, "");
    await waitFor(() => obj(page, id3), 10000);
    await openLife(page, id3);
    await tap(page, "#life-animate");
    await waitFor(() => page.$("#life-posed"), 15000);
    check(!(await page.$("#life-remake")) && Boolean(await page.$("#life-animate-anyway")), `[${size}] a model with no words to be made from is offered only "Animate it as it is"`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
