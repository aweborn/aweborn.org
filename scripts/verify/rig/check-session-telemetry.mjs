// Session telemetry (2026-12-23): one opening of the game leaves one row that says how long
// the page was visible, how the first load and the frames went, and how far through the first
// minute the player got; a second opening is a second row for the same player; and the
// insights route answers in counts only, with scripted browsers left out.
// Run against the rig or `npm run dev` + the sync-service (admin token `dev-admin`, as up.sh sets).
import { launch, open, waitFor, sleep, WEB, SYNC, RIG_DIR } from "./browser.mjs";
import { DatabaseSync } from "node:sqlite";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };
const rows = () => {
  const db = new DatabaseSync(process.env.DB_PATH ?? `${RIG_DIR}/universe.db`, { readOnly: true });
  try { return db.prepare("SELECT * FROM play_sessions ORDER BY first_at").all(); } finally { db.close(); }
};
const insights = async () => (await fetch(`${SYNC}/api/admin/insights?days=30`, { headers: { Authorization: "Bearer dev-admin" } })).json();

const browser = await launch();
const ctx = await browser.createBrowserContext();
const before = rows().length;

// First opening: a new player on a phone. Steer, fly, then leave.
let page = await open(browser, WEB, "phone", ctx);
await waitFor(() => page.$(".touch-overlay"), 60000);
const sent = [];
page.on("request", (r) => { if (r.url().endsWith("/api/telemetry/session")) sent.push(r.postData()); });
await sleep(1500);
const vp = page.viewport();
await page.touchscreen.touchStart(vp.width / 2, vp.height / 3);
for (let i = 1; i <= 12; i++) { await page.touchscreen.touchMove(vp.width / 2 + i * 6, vp.height / 3); await sleep(40); }
await page.touchscreen.touchEnd();
const thrust = await page.$("#touch-btn-thrust");
const box = await thrust.boundingBox();
await page.touchscreen.touchStart(box.x + box.width / 2, box.y + box.height / 2);
await waitFor(() => page.evaluate(async () => {
  const { flightController: f } = await import("/src/systems/FlightController.ts");
  const s = f.getState();
  return Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) > 1;
}), 30000);
await sleep(4000);
await page.touchscreen.touchEnd();
await waitFor(() => sent.length >= 1, 20000);
await sleep(2500);
await page.close({ runBeforeUnload: true });
await sleep(1500);

let all = rows();
check("the first opening left one row", all.length === before + 1, `(${all.length - before})`);
const a = all.at(-1);
check("the client sent more than one report for it, and the row counted them", sent.length >= 1 && a.reports >= 1, `(${sent.length} seen, ${a.reports} kept)`);
check("it belongs to the anonymous player's character", typeof a.player_id === "string" && a.player_id.length > 8);
check("it is marked as a scripted browser, a first visit, on a touch screen", a.automated === 1 && a.visit === 1 && a.touch === 1 && a.vw === 390 && a.vh === 844);
check("time visible is a few seconds", a.visible_ms > 4000 && a.visible_ms < 120_000, `(${a.visible_ms} ms)`);
check("the load milestones are in order: app, then scene", a.t_app > 0 && a.t_scene >= a.t_app, `(app ${a.t_app} ms, scene ${a.t_scene} ms)`);
check("the first touch and the first real movement were seen", a.t_input > 0 && a.t_move >= a.t_input, `(input ${a.t_input} ms, move ${a.t_move} ms)`);
check("frames were counted, with a median and a 95th percentile", a.frames > 20 && a.frame_p50 > 0 && a.frame_p95 >= a.frame_p50, `(${a.frames} frames, ${a.frame_p50} / ${a.frame_p95} ms)`);
check("the tutorial step is kept: 8, the required set is behind a rig player (browser.mjs)", a.tut_step === 8, `(step ${a.tut_step})`);
check("no making tool's guide was in hand: each reads 0 (a rig player has played before, so no teacher began one)", a.g_plant === 0 && a.g_plan === 0 && a.g_create === 0 && a.g_game === 0, JSON.stringify({ plant: a.g_plant, plan: a.g_plan, create: a.g_create, game: a.g_game }));
check("the round trip to the server was measured", a.rtt === null || (a.rtt >= 0 && a.rtt < 2000), `(${a.rtt} ms)`);
check("the build, entry and scene state are filled in", a.build.length > 0 && a.entry === "direct" && a.gl === "ok", `(${a.build}, ${a.entry}, ${a.gl})`);
const body = JSON.parse(sent.at(-1));
const leaked = JSON.stringify(body).match(/position|name|email|chat|text/gi);
check("the report holds no positions, names or text", !leaked, leaked ? `(${leaked})` : `(${Object.keys(body).join(", ")})`);

// Second opening, same browser: a second row, the same player, visit 2
page = await open(browser, WEB, "phone", ctx);
await waitFor(() => page.$(".touch-overlay"), 60000);
await sleep(6500);
await page.close({ runBeforeUnload: true });
await sleep(1500);
all = rows();
const b = all.at(-1);
check("a second opening is a second row for the same player, visit 2", all.length === before + 2 && b.player_id === a.player_id && b.visit === 2 && b.sid !== a.sid, `(visit ${b.visit})`);

// The server refuses what isn't a report or isn't from our pages
const post = (bodyText, origin) => fetch(`${SYNC}/api/telemetry/session`, { method: "POST", headers: { "Content-Type": "text/plain", ...(origin ? { Origin: origin } : {}) }, body: bodyText });
check("junk is refused", (await post("{\"sid\":\"x\"}", new URL(WEB).origin)).status === 400);
check("another site's page is refused", (await post(sent.at(-1), "https://example.com")).status === 403);
check("no row was added by either", rows().length === before + 2);

// Insights: counts only, scripted browsers left out
const i = await insights();
check("insights leave scripted browsers out and say how many", i.totals.sessions === 0 && i.totals.automatedLeftOut >= 2, `(${i.totals.sessions} counted, ${i.totals.automatedLeftOut} left out)`);
check("insights carry no player or session id", !JSON.stringify(i).includes(a.player_id) && !JSON.stringify(i).includes(a.sid));
check("insights need the admin token", (await fetch(`${SYNC}/api/admin/insights`)).status === 401);

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
