// The Plan sheet on a phone (playtest 2026-11-08, fixed 2026-12-10): with chips, a blueprint,
// three makings (two failed) and the buttons, nothing may leave the sheet or sit on the
// thumb controls; a failed row shows a short reason and Retry, and Retry asks for that row only.
// The planner's routes are faked (no gen AI in the sandbox); the player and the world are real.
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, enterWorld, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const json = (req, body) => req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": req.headers().origin ?? "*", "Access-Control-Allow-Credentials": "true" }, body: JSON.stringify(body) });

const browser = await launch();
for (const size of ["phone", "small", "landscape", "desktop"]) {
  const touch = size !== "desktop";
  const ctx = await browser.createBrowserContext();
  const page = await open(browser, undefined, size, ctx);
  await waitFor(() => page.$(touch ? ".touch-overlay" : ".canvas-container canvas"), 60000);
  await savedPlayer(page);
  const worldId = await plantWorld(page, "The Drift");
  const asset = (key) => ({ key, kind: "model", prompt: key, quality: "quick", at: [0, 0, 0] });
  const blueprint = {
    id: "bp-rig", version: 3, worldId, name: "The Drift",
    style: { artDirection: "floating stone gardens at dusk", palette: ["#223355", "#8866aa", "#ffcc88"], lighting: "dusk" },
    terrain: { kind: "voxel", size: [64, 32, 64], seed: 1, blocks: [{ id: "stone", name: "Stone", color: "#777777" }], features: [] },
    assets: [asset("sky-shrine"), asset("drifting-stones"), asset("hanging-roots")],
    estimate: { items: [{ key: "sky-shrine", mana: 60 }, { key: "drifting-stones", mana: 60 }, { key: "hanging-roots", mana: 60 }], planner: 3, total: 183 },
  };
  const manifests = [];
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (!u.pathname.startsWith("/api/player/plan") && !u.pathname.startsWith("/api/player/create/")) return req.continue();
    if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: { "Access-Control-Allow-Origin": req.headers().origin ?? "*", "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET,POST" } });
    if (u.pathname === "/api/player/plan/models") return json(req, { models: ["anthropic/claude-opus"], default: "anthropic/claude-opus" });
    if (u.pathname === "/api/player/plan/versions") return json(req, { versions: [] });
    if (u.pathname === "/api/player/plan/manifest") {
      const keys = JSON.parse(req.postData() ?? "{}").keys ?? [];
      manifests.push(keys);
      const first = manifests.length === 1;
      return json(req, { terrain: blueprint.terrain, items: keys.map((key) => (first && key !== "hanging-roots"
        ? { key, error: "failed", message: "The forge was busy. Nothing was drawn. Try again in a minute." }
        : { key, jobId: `job-${key}` })) });
    }
    if (u.pathname.startsWith("/api/player/create/")) return json(req, { status: "running", kind: "model", progress: 40 });
    if (u.pathname === "/api/player/plan" && req.method() === "GET") {
      return json(req, { session: { sessionId: "s-rig", blueprint, jobs: [], turns: [
        { who: "you", text: "A drifting garden of stones in the dusk, with a shrine in the sky." },
        { who: "planner", text: "Lovely. I see three pieces: a sky shrine, drifting stones and hanging roots. Shall the stones move, or hang still?", chips: ["They drift slowly", "They hang still", "Some of each", "Add lanterns"] },
      ] } });
    }
    return req.continue();
  });
  await enterWorld(page, worldId);
  await sleep(1500);
  await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  const opened = await waitFor(async () => { await page.evaluate(() => document.querySelector("#planner-open")?.click()); return page.$(".planner .planner-form"); }, 20000, 800);
  check(`${size}: the Plan sheet opens`, !!opened);
  if (!opened) { await page.screenshot({ path: `${RIG_DIR}/plan-sheet-${size}-closed.png` }); await ctx.close(); continue; }
  await sleep(800);
  await page.evaluate(() => [...document.querySelectorAll(".planner-manifest")].find((b) => /model/i.test(b.textContent))?.click());
  await waitFor(() => page.$(".planner-making-retry"), 10000);
  await sleep(600);
  const measure = () => page.evaluate(() => {
    const sheet = document.querySelector(".planner").getBoundingClientRect();
    const out = [];
    for (const sel of [".planner-head", ".planner-scroll", ".planner-actions", ".planner-form"]) {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      if (r && (r.top < sheet.top - 1 || r.bottom > sheet.bottom + 1)) out.push(`${sel} ${Math.round(r.top)}-${Math.round(r.bottom)} vs sheet ${Math.round(sheet.top)}-${Math.round(sheet.bottom)}`);
    }
    const hit = [];
    for (const el of document.querySelectorAll(".touch-overlay button, .touch-joystick-base, .touch-dock")) {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility === "hidden" || getComputedStyle(el).display === "none") continue;
      if (r.left < sheet.right && r.right > sheet.left && r.top < sheet.bottom && r.bottom > sheet.top) hit.push(el.id || el.className);
    }
    const sc = document.querySelector(".planner-scroll");
    const retry = document.querySelector(".planner-making-retry").getBoundingClientRect();
    return { out, hit, scrolls: sc.scrollHeight > sc.clientHeight, canScroll: getComputedStyle(sc).overflowY, retry: [Math.round(retry.width), Math.round(retry.height)],
      why: document.querySelector(".planner-making-why")?.textContent, rows: document.querySelectorAll(".planner-making").length, input: document.querySelector(".planner-input").getBoundingClientRect().height };
  });
  let m = await measure();
  check(`${size}: the title, buttons and input stay inside the sheet`, m.out.length === 0, m.out.join("; "));
  check(`${size}: the sheet doesn't sit on the thumb controls or the dock`, m.hit.length === 0, m.hit.join(", "));
  if (touch) check(`${size}: the middle of the sheet is the scroll area`, m.canScroll === "auto", `(overflow-y ${m.canScroll}, taller than its box: ${m.scrolls})`);
  check(`${size}: three making rows, the failed ones say why`, m.rows === 3 && /busy/.test(m.why ?? ""), `(${m.rows} rows; "${m.why}")`);
  if (touch) check(`${size}: Retry is a full touch target`, m.retry[0] >= 44 && m.retry[1] >= 44, `(${m.retry.join(" x ")} px)`);
  await page.evaluate(() => document.querySelector(".planner-making-retry").scrollIntoView({ block: "center" }));
  await sleep(300);
  await page.screenshot({ path: `${RIG_DIR}/plan-sheet-${size}.png` });
  await page.evaluate(() => document.querySelector(".planner-making-retry").click());
  await waitFor(() => manifests.length === 2, 8000);
  await sleep(500);
  const after = await page.evaluate(() => [...document.querySelectorAll(".planner-making")].map((li) => li.textContent.replace(/\s+/g, " ").trim()));
  check(`${size}: Retry asks for that one row`, manifests[1]?.length === 1, `(${JSON.stringify(manifests[1])})`);
  check(`${size}: the other rows stay in the list`, after.length === 3 && after.filter((t) => /Retry/.test(t)).length === 1, `(${after.join(" | ")})`);
  const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
  check(`${size}: no page errors`, errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
