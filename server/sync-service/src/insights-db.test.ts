/** The insights database and the service that answers from it (Alex, 2026-12-23). */
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { PlaySessions } from "./play-sessions.js";
import { buildInsightsDb, metricsOf } from "./insights-db.js";
import { buildInsights } from "./insights.js";
import { answer, MAX_ROWS, type ReadDb } from "./insights-server.js";
import { cleanSessionReport } from "../../../shared/session-report.js";

const DAY = 24 * 3600_000;
const T0 = Date.UTC(2026, 11, 1, 12);
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Version/19.1 Mobile/15E148 Safari/604.1";

let seq = 0;
const report = (over: Record<string, unknown> = {}) => cleanSessionReport({
  sid: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, build: "abc1234", visit: 1,
  device: { touch: true, vw: 390, vh: 844, dpr: 3, cores: 6 },
  ms: { visible: 45_000, app: 900, scene: 3000, input: 5000, move: 9000 },
  frames: { n: 2400, p50: 16.7, p95: 20, slow: 0, stalls: 0, first: { n: 600, p50: 17, slow: 0 } },
  onboarding: { step: 2, state: "showing" }, ...over,
})!;

function game() {
  const db = new Database(":memory:");
  const clock = { now: T0 };
  const sessions = new PlaySessions(db, () => clock.now);
  sessions.report("character-anna", report(), UA);
  sessions.report("character-ben", report({ ms: { visible: 6000, app: 2000, scene: 11_000 } }), UA);
  sessions.report(null, report({ ms: { visible: 2000 } }), UA);
  sessions.report(null, report({ automated: true }), UA);
  clock.now = T0 + DAY;
  sessions.report("character-anna", report({ visit: 2 }), UA);
  return { db, sessions, clock };
}

test("the insights database: sessions without ids, a report and metrics per day, history kept", () => {
  const { db, sessions, clock } = game();
  const target = new Database(":memory:");
  const first = buildInsightsDb(db, target, { now: T0 + 2 * DAY, snapshotAt: "2026-12-03T12:07:00Z" });
  assert.deepEqual(first, { sessions: 5, day: "2026-12-03" });

  // Every session is there; none carries a player id or a session id
  const rows = target.prepare("SELECT * FROM sessions ORDER BY session").all() as Array<Record<string, unknown>>;
  assert.equal(rows.length, 5);
  assert.equal("sid" in rows[0] || "player_id" in rows[0], false);
  const everything = JSON.stringify(target.prepare("SELECT * FROM sessions").all()) + JSON.stringify(target.prepare("SELECT * FROM daily_report").all());
  assert.equal(/character-|00000000-0000-4000/.test(everything), false);
  // A player is a number in order of first visit; the same player keeps it on a later day; a guest has none
  assert.deepEqual(rows.map((r) => r.player), [1, null, 2, null, 1]);
  assert.deepEqual(rows.map((r) => r.day), ["2026-12-01", "2026-12-01", "2026-12-01", "2026-12-01", "2026-12-02"]);
  assert.equal((target.prepare("SELECT COUNT(*) AS n FROM human_sessions").get() as { n: number }).n, 4);
  // "Who came back" can be asked of it
  assert.equal((target.prepare("SELECT COUNT(*) AS n FROM (SELECT player FROM human_sessions WHERE player IS NOT NULL GROUP BY player HAVING COUNT(DISTINCT day) > 1)").get() as { n: number }).n, 1);

  // The day's report and its headline numbers
  const kept = target.prepare("SELECT day, window_days, json, markdown FROM daily_report").all() as Array<{ day: string; json: string; markdown: string }>;
  assert.equal(kept.length, 1);
  assert.equal(JSON.parse(kept[0].json).totals.sessions, 4);
  assert.match(kept[0].markdown, /## Do people stay/);
  const metric = (day: string, name: string) => target.prepare("SELECT value, n FROM metrics WHERE day = ? AND metric = ?").get(day, name) as { value: number | null; n: number };
  assert.deepEqual(metric("2026-12-03", "sessions"), { value: 4, n: 4 });
  assert.deepEqual(metric("2026-12-03", "gone_within_10s"), { value: 0.5, n: 4 });
  assert.deepEqual(metric("2026-12-03", "slow_load"), { value: 0.333, n: 3 });

  // Every metric and every sessions column is explained in the dictionary
  const words = new Set((target.prepare("SELECT tbl || '.' || col AS k FROM dictionary").all() as Array<{ k: string }>).map((r) => r.k));
  for (const m of metricsOf(buildInsights(db, { now: T0 }))) assert.ok(words.has(`metric.${m.metric}`), `no meaning for metric ${m.metric}`);
  for (const c of target.prepare("SELECT name FROM pragma_table_info('sessions')").all() as Array<{ name: string }>) assert.ok(words.has(`sessions.${c.name}`), `no meaning for sessions.${c.name}`);

  // The next day: a player is deleted from the game. Their rows leave; yesterday's report stays.
  db.prepare("DELETE FROM play_sessions WHERE player_id = 'character-ben'").run();
  clock.now = T0 + 3 * DAY;
  sessions.report("character-cara", report(), UA);
  buildInsightsDb(db, target, { now: T0 + 3 * DAY });
  assert.deepEqual((target.prepare("SELECT player FROM sessions ORDER BY session").all() as Array<{ player: number | null }>).map((r) => r.player), [1, null, null, 1, 2]);
  assert.deepEqual((target.prepare("SELECT day FROM daily_report ORDER BY day").all() as Array<{ day: string }>).map((r) => r.day), ["2026-12-03", "2026-12-04"]);
  assert.equal(metric("2026-12-03", "sessions").value, 4);
  assert.equal(metric("2026-12-04", "sessions").value, 4);
  // Built twice in a day: one row, the later one
  buildInsightsDb(db, target, { now: T0 + 3 * DAY + 3600_000 });
  assert.equal((target.prepare("SELECT COUNT(*) AS n FROM daily_report").get() as { n: number }).n, 2);
  assert.equal((target.prepare("SELECT value FROM meta WHERE key = 'built_at'").get() as { value: string }).value, new Date(T0 + 3 * DAY + 3600_000).toISOString());
});

test("a game database from before sessions were recorded still builds: a baseline report, no sessions", () => {
  const target = new Database(":memory:");
  assert.deepEqual(buildInsightsDb(new Database(":memory:"), target, { now: T0 }), { sessions: 0, day: "2026-12-01" });
  assert.equal(JSON.parse((target.prepare("SELECT json FROM daily_report").get() as { json: string }).json).totals.sessions, 0);
});

test("a snapshot from before a column existed still builds: that column reads as not known", () => {
  const { db } = game();
  db.prepare("UPDATE play_sessions SET g_plant = 4 WHERE player_id = 'character-anna'").run();
  // The hour a build that adds columns is deployed, the snapshot can be from the table as it was
  for (const c of ["g_plan", "g_create", "g_game"]) db.exec(`ALTER TABLE play_sessions DROP COLUMN ${c}`);
  const target = new Database(":memory:");
  const built = buildInsightsDb(db, target, { now: T0 + 2 * DAY, snapshotAt: "2026-12-03T12:07:00Z" });
  assert.equal(built.sessions, 5);
  const rows = target.prepare("SELECT g_plant, g_plan FROM sessions WHERE player = 1 ORDER BY started_at").all() as Array<{ g_plant: number | null; g_plan: number | null }>;
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ g_plant: 4, g_plan: null }, { g_plant: 4, g_plan: null }]);
});

test("the insights service answers reads and refuses everything else", () => {
  const { db } = game();
  const file = new Database(":memory:");
  buildInsightsDb(db, file, { now: T0 + 2 * DAY, snapshotAt: "2026-12-03T12:07:00Z" });
  const read = file as unknown as ReadDb;
  const get = (url: string, now = T0 + 2 * DAY) => answer(read, "GET", url, "", now);
  const query = (sql: string) => { const r = answer(read, "POST", "/query", JSON.stringify({ sql })); return { status: r.status, ...JSON.parse(r.body) }; };

  assert.deepEqual(JSON.parse(get("/health").body), { ok: true, builtAt: "2026-12-03T12:00:00.000Z", snapshotAt: "2026-12-03T12:07:00Z", stale: false });
  assert.equal(JSON.parse(get("/health", T0 + 9 * DAY).body).stale, true);
  assert.match(get("/report").body, /^# Aweborn insights/);
  assert.equal(get("/report").type.startsWith("text/markdown"), true);
  assert.equal(JSON.parse(get("/report.json?day=2026-12-03").body).totals.sessions, 4);
  assert.equal(get("/report?day=2026-11-01").status, 404);
  assert.equal(get("/report?day=yesterday").status, 400);
  assert.deepEqual(JSON.parse(get("/metrics?metric=sessions").body).rows, [{ day: "2026-12-03", metric: "sessions", value: 4, n: 4 }]);
  assert.ok(JSON.parse(get("/dictionary").body).rows.length > 40);
  assert.equal(get("/nothing").status, 404);

  // Any read an agent can think of
  const q = query("SELECT os, COUNT(*) AS sessions, ROUND(AVG(visible_ms) / 1000) AS stay_s FROM human_sessions GROUP BY os");
  assert.equal(q.status, 200);
  assert.deepEqual(q.columns, ["os", "sessions", "stay_s"]);
  assert.deepEqual(q.rows, [{ os: "ios", sessions: 4, stay_s: 25 }]);
  assert.equal(query("WITH a AS (SELECT 1 AS x) SELECT x FROM a").status, 200);
  // Nothing that writes, attaches or changes the file
  for (const sql of ["DELETE FROM sessions", "DROP TABLE metrics", "UPDATE meta SET value = 'x'", "ATTACH DATABASE '/data/universe.db' AS game", "CREATE TABLE t (x)", "VACUUM"]) {
    assert.equal(query(sql).status, 400, sql);
  }
  assert.equal(query("SELECT 1; DROP TABLE metrics").status, 400);
  assert.equal(query("SELECT nope FROM sessions").status, 400);
  assert.equal(answer(read, "POST", "/query", "not json").status, 400);
  assert.equal((file.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n, 5);
  // Long answers are cut, and say so
  const big = query("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 6000) SELECT x FROM n");
  assert.equal(big.rows.length, MAX_ROWS);
  assert.equal(big.truncated, true);
});
