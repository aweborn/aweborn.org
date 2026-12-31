/** Play sessions and the insights read from them (Alex, 2026-12-23). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { PlaySessions, MIN_GAP_MS, RETENTION_MS, MAX_NEW_PER_MIN } from "./play-sessions.js";
import { buildInsights, renderInsights } from "./insights.js";
import { cleanSessionReport, type SessionReport } from "../../../shared/session-report.js";
import type { SqlDb } from "./build-requests.js";

const DAY = 24 * 3600_000;
const T0 = Date.UTC(2026, 11, 1, 12);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";
const DESK = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

let seq = 0;
function report(over: Record<string, unknown> = {}): SessionReport {
  const sid = `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  const r = cleanSessionReport({
    sid, build: "abc1234", visit: 1, entry: "world-link", device: { touch: true, vw: 390, vh: 844, dpr: 3, cores: 6 },
    ms: { visible: 45_000, ttfb: 120, app: 900, scene: 3000, input: 5000, move: 9000, world: null },
    frames: { n: 2400, p50: 16.7, p95: 20, slow: 0.001, stalls: 0, first: { n: 600, p50: 17, slow: 0 } },
    quality: { setting: "auto", tier: 1, declines: 0 }, rtt: 60, onboarding: { step: 2, state: "showing" }, worlds: 0, gl: "ok",
    ...over,
  });
  assert.ok(r);
  return r;
}
function store(): { db: SqlDb; sessions: PlaySessions; clock: { now: number } } {
  const db = new DatabaseSync(":memory:") as unknown as SqlDb;
  const clock = { now: T0 };
  return { db, sessions: new PlaySessions(db, () => clock.now), clock };
}

test("a report is cleaned: clamped, typed, unknown fields dropped, junk refused", () => {
  assert.equal(cleanSessionReport(null), null);
  assert.equal(cleanSessionReport({ sid: "nope" }), null);
  assert.equal(cleanSessionReport({ sid: "x'; DROP TABLE play_sessions; --" }), null);
  const r = cleanSessionReport({
    sid: "0f8fad5b-d9cb-469f-a165-70867728950e", build: "<script>", visit: -4, entry: "elsewhere", name: "Alex",
    device: { vw: 1e12, dpr: "3" }, ms: { visible: 1e15, scene: -5, move: Number.NaN }, frames: { p50: 99999, slow: 7 },
    quality: { setting: 9 }, onboarding: { step: 12, state: "?" }, gl: "weird",
  })!;
  assert.equal(r.build, "unknown");
  assert.equal(r.visit, 1);
  assert.equal(r.entry, "direct");
  assert.equal("name" in r, false);
  assert.equal(r.device.vw, 10_000);
  assert.equal(r.device.dpr, 0);
  assert.equal(r.ms.visible, DAY);
  assert.equal(r.ms.scene, 0);
  assert.equal(r.ms.move, null);
  assert.equal(r.frames.p50, 1000);
  assert.equal(r.frames.slow, 1);
  assert.equal(r.quality.setting, 3);
  assert.equal(r.onboarding.step, 3);
  assert.equal(r.onboarding.state, "showing");
  assert.equal(r.gl, "ok");
});

test("one row per session: later reports update it, too-fast ones wait, another player's are refused", () => {
  const { db, sessions, clock } = store();
  const r = report({ ms: { visible: 10_000, scene: 3000 } });
  assert.equal(sessions.report(null, r, IPHONE), "saved");
  assert.equal(sessions.report(null, r, IPHONE), "too_soon");
  clock.now += MIN_GAP_MS;
  // The guest's session cookie arrived: the row gains its player, once
  assert.equal(sessions.report("p1", { ...r, ms: { ...r.ms, visible: 40_000, move: 12_000 } }, IPHONE), "saved");
  clock.now += MIN_GAP_MS;
  assert.equal(sessions.report("p2", r, IPHONE), "not_yours");
  // A smaller, later number never shortens the session
  assert.equal(sessions.report("p1", { ...r, ms: { ...r.ms, visible: 5000 } }, IPHONE), "saved");
  const rows = db.prepare("SELECT * FROM play_sessions").all() as Array<Record<string, unknown>>;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].player_id, "p1");
  assert.equal(rows[0].visible_ms, 40_000);
  assert.equal(rows[0].reports, 3);
  assert.equal(rows[0].first_at, T0 - 10_000);
  assert.equal(rows[0].os, "ios");
  assert.equal(rows[0].browser, "safari");
});

test("the tutorial step: kept as the furthest reached, clamped, absent on an old page, and added to a table from before it", () => {
  const { db, sessions, clock } = store();
  const r = report({ tutorial: 3 });
  assert.equal(r.tutorial, 3);
  assert.equal(report({ tutorial: 99 }).tutorial, 8);
  assert.equal(report({ tutorial: "x" }).tutorial, 0);
  assert.equal(report().tutorial, 0); // a page from before the tutorial sends none
  assert.equal(sessions.report("p1", r, IPHONE), "saved");
  clock.now += MIN_GAP_MS;
  assert.equal(sessions.report("p1", { ...r, tutorial: 6 }, IPHONE), "saved");
  clock.now += MIN_GAP_MS;
  // A later report that says less (the page was reloaded mid-session) never takes it back
  assert.equal(sessions.report("p1", { ...r, tutorial: 2 }, IPHONE), "saved");
  assert.equal((db.prepare("SELECT tut_step FROM play_sessions").get() as { tut_step: number }).tut_step, 6);

  // A database made before the column existed gains it, at 0, and keeps its rows
  const old = new DatabaseSync(":memory:") as unknown as SqlDb;
  new PlaySessions(old, () => T0);
  old.exec("ALTER TABLE play_sessions DROP COLUMN tut_step");
  const again = new PlaySessions(old, () => T0);
  assert.equal(again.report(null, report({ tutorial: 4 }), DESK), "saved");
  assert.equal((old.prepare("SELECT tut_step FROM play_sessions").get() as { tut_step: number }).tut_step, 4);
});

test("the making tools' guides: each kept as the furthest step in hand, clamped to its own guide, absent on an old page, added to an older table", () => {
  const { db, sessions, clock } = store();
  const r = report({ guides: { plant: 3, plan: 99, create: "x", game: 5, library: 4 } });
  // Plan has five steps (6 = finished); Games has four (5 = finished); a tool with no guide is dropped
  assert.deepEqual(r.guides, { plant: 3, plan: 6, create: 0, game: 5 });
  assert.deepEqual(report().guides, { plant: 0, plan: 0, create: 0, game: 0 }); // a page from before the guides sends none
  assert.deepEqual(report({ guides: "x" }).guides, { plant: 0, plan: 0, create: 0, game: 0 });
  assert.equal(report({ guides: { game: 6 } }).guides.game, 5);
  assert.equal(sessions.report("p1", r, IPHONE), "saved");
  clock.now += MIN_GAP_MS;
  // A later report that says less for one guide and more for another: each keeps its furthest
  assert.equal(sessions.report("p1", { ...r, guides: { plant: 6, plan: 2, create: 4, game: 0 } }, IPHONE), "saved");
  const row = db.prepare("SELECT g_plant, g_plan, g_create, g_game FROM play_sessions").get() as Record<string, number>;
  assert.deepEqual({ ...row }, { g_plant: 6, g_plan: 6, g_create: 4, g_game: 5 });

  // A database made before the columns existed gains them, at 0
  const old = new DatabaseSync(":memory:") as unknown as SqlDb;
  new PlaySessions(old, () => T0);
  for (const c of ["g_plant", "g_plan", "g_create", "g_game"]) old.exec(`ALTER TABLE play_sessions DROP COLUMN ${c}`);
  const again = new PlaySessions(old, () => T0);
  assert.equal(again.report(null, report({ guides: { create: 5 } }), DESK), "saved");
  assert.deepEqual({ ...(old.prepare("SELECT g_plant, g_create FROM play_sessions").get() as Record<string, number>) }, { g_plant: 0, g_create: 5 });
});

test("bounded: a flood of new sessions is refused past the cap, old rows are deleted", () => {
  const { sessions, clock } = store();
  for (let i = 0; i < MAX_NEW_PER_MIN; i++) assert.equal(sessions.report(null, report(), DESK), "saved");
  assert.equal(sessions.report(null, report(), DESK), "busy");
  clock.now += 60_000;
  assert.equal(sessions.report(null, report(), DESK), "saved");
  assert.equal(sessions.stats().rows, MAX_NEW_PER_MIN + 1);
  clock.now += RETENTION_MS + DAY;
  sessions.prune();
  assert.deepEqual(sessions.stats(), { rows: 0, refused: 1 });
});

test("insights: staying, coming back, the first minute, and how the device did", () => {
  const { db, sessions, clock } = store();
  const day = (n: number) => { clock.now = T0 + n * DAY; };
  // Day 0: three first-time players on phones. One leaves in 6 s on a choppy phone with a slow load;
  // one moves and stays 45 s; one enters a world and stays six minutes.
  day(0);
  sessions.report("gone", report({ ms: { visible: 6000, app: 2500, scene: 11_000 }, frames: { n: 90, p50: 40, p95: 90, slow: 0.3, stalls: 2, first: { n: 90, p50: 40, slow: 0.3 } }, onboarding: { step: 0, state: "showing" } }), IPHONE);
  sessions.report("mover", report(), IPHONE);
  sessions.report("stayer", report({ ms: { visible: 360_000, app: 800, scene: 2500, input: 4000, move: 7000, world: 40_000 }, onboarding: { step: 3, state: "completed" }, worlds: 2 }), IPHONE);
  // A scripted browser, and a guest who never got a session: the first is left out, the second counted
  sessions.report(null, report({ automated: true }), DESK);
  sessions.report(null, report({ device: { touch: false, vw: 1280, vh: 720, dpr: 1, cores: 4 }, ms: { visible: 3000, app: 1200 }, frames: { n: 0 }, onboarding: { step: 0, state: "showing" }, gl: "none" }), DESK);
  // Day 1: the stayer returns on a desk. Day 3: the mover returns.
  day(1);
  sessions.report("stayer", report({ visit: 2, entry: "direct", device: { touch: false, vw: 1440, vh: 900, dpr: 2, cores: 10 }, ms: { visible: 600_000, app: 500, scene: 1500, input: 2000, move: 2500, world: 9000 }, onboarding: { step: 3, state: "before" } }), DESK);
  day(3);
  sessions.report("mover", report({ visit: 2, build: "def5678" }), IPHONE);
  // Older tables, for the baseline
  db.exec("CREATE TABLE character (id TEXT PRIMARY KEY, accountId TEXT NOT NULL, createdAt INTEGER NOT NULL)");
  db.prepare("INSERT INTO character VALUES ('gone', 'a1', ?), ('mover', 'a2', ?)").run(T0, T0);
  db.exec("CREATE TABLE flight_samples (player_id TEXT NOT NULL, t INTEGER NOT NULL, x REAL, y REAL, z REAL, mode INTEGER)");
  for (const t of [0, 2000, 4000, 20 * 60_000, 20 * 60_000 + 60_000]) db.prepare("INSERT INTO flight_samples VALUES ('mover', ?, 0, 0, 0, 0)").run(T0 + t);

  const i = buildInsights(db, { now: T0 + 10 * DAY, days: 30 });
  assert.deepEqual(i.totals, { sessions: 6, players: 3, sessionsWithoutPlayer: 1, firstVisits: 4, automatedLeftOut: 1, thin: true });
  assert.equal(i.stay.under10s.n, 2);
  assert.equal(i.stay.over5min.n, 2);
  // All three players have had their week: two came back within it, one of them the next day
  assert.equal(i.retention.cohort, 3);
  assert.equal(i.retention.cameBackWithin7Days.n, 2);
  assert.equal(i.retention.cameBackNextDay.n, 1);
  assert.equal(i.retention.everCameBack.rate, 0.667);
  // The first minute, first visits only: 4 opened, 3 saw the scene, 2 touched and moved, 1 entered a world
  assert.deepEqual(i.firstMinute.funnel.map((s) => s.sessions), [4, 4, 3, 2, 2, 1]);
  assert.equal(i.firstMinute.guide.step2.n, 2);
  assert.equal(i.firstMinute.guide.completed.n, 1);
  // The device: one choppy session of the five that counted frames, one slow load, one with no WebGL
  assert.equal(i.performance.choppy.n, 1);
  assert.equal(i.performance.choppy.of, 5);
  assert.equal(i.performance.slowLoad.n, 1);
  assert.equal(i.performance.noWebgl.n, 1);
  assert.equal(i.performanceAndStaying.choppy.staySeconds.p50, 6);
  assert.equal(i.performanceAndStaying.smooth.sessions, 4);
  assert.deepEqual(i.performance.byDevice.map((g) => [g.group, g.sessions]), [["ios touch", 4], ["mac no touch", 2]]);
  assert.deepEqual(i.byBuild.map((g) => g.group), ["def5678", "abc1234"]);
  assert.deepEqual(i.byDay.map((d) => [d.day, d.sessions, d.newPlayers]), [["2026-12-01", 4, 3], ["2026-12-02", 1, 0], ["2026-12-04", 1, 0]]);
  // The baseline from older tables: two sittings (a 20-minute gap splits them), one under 30 s
  assert.equal(i.baseline.charactersEver, 2);
  assert.equal(i.baseline.flew14Days_sittings, 2);
  assert.equal(i.baseline.flew14Days_sittingsUnder30s, 1);

  // No id of any kind leaves: not a player, not a session
  const text = JSON.stringify(i) + renderInsights(i);
  for (const id of ["gone", "mover", "stayer", "00000000-0000-4000"]) assert.equal(text.includes(id), false, `${id} is in the output`);
  assert.match(renderInsights(i), /## The first minute \(first visits only, 4 ⚠︎\)/);

});

test("insights on a database with no sessions table: the baseline and a caveat, no error", () => {
  const db = new DatabaseSync(":memory:") as unknown as SqlDb;
  const i = buildInsights(db, { now: T0 });
  assert.equal(i.totals.sessions, 0);
  assert.equal(i.stay.seconds.p50, null);
  assert.match(i.caveats[0], /No sessions recorded/);
  assert.ok(renderInsights(i).length > 200);
});
