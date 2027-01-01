/**
 * The insights database (Alex, 2026-12-23: "ABSOLUTELY NO publishing of data to the public repo.
 * Make an insights database or something and give engineering access to it. Eventually other
 * agents will need the insights as well such as business, product, and marketing.").
 *
 * A second, small SQLite file beside the game's, made for reading by the company's agents. It is
 * rebuilt every hour from the latest snapshot of universe.db (never the live file) by the
 * `insights-build` CronJob, and served read-only to the Tailnet by insights-server.ts.
 *
 *   node dist/server/sync-service/src/insights-db.js
 *   Env: SOURCE (latest.db.gz or a .db), TARGET (insights.db), SNAPSHOT_META (latest.json, optional)
 *
 * What it holds:
 *   sessions       one row per opening of the game, WITHOUT the player or session id. `player` is
 *                  a number handed out in order of first visit inside this file; it lets "did they
 *                  come back" be asked and means nothing anywhere else. Replaced on every build,
 *                  so a deleted player's rows are gone within the hour.
 *   human_sessions the same without scripted browsers (a view): start here.
 *   daily_report   the report of insights.ts for each day it was built, as JSON and as a page.
 *                  One row a day, kept: the history of the numbers.
 *   metrics        the headline numbers of each day's report, one row per day and metric, so a
 *                  trend is one SELECT.
 *   dictionary     what every table, column and metric means. Read this first.
 *   meta           when it was built and from which snapshot.
 *
 * Nothing here is a player's id, a session's id, a name, text or a position. It is still private:
 * it never goes in the repository, a pull request or a public log.
 */
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createGunzip } from "node:zlib";
import type { SqlDb } from "./build-requests.js";
import { buildInsights, renderInsights, type Insights, type Rate, type Spread } from "./insights.js";

export const INSIGHTS_DB_SCHEMA = 1;
const DAY = 24 * 3600_000;

/** Columns copied as they are from play_sessions. Everything except sid and player_id. */
const COPIED = [
  "build", "visit", "entry", "standalone", "automated", "os", "browser", "touch", "vw", "vh", "dpr", "cores", "memory",
  "visible_ms", "t_ttfb", "t_app", "t_scene", "t_input", "t_move", "t_world",
  "frames", "frame_p50", "frame_p95", "slow_share", "stalls", "first_frames", "first_p50", "first_slow_share",
  "q_setting", "q_tier", "q_declines", "rtt", "ob_step", "ob_state", "worlds", "gl", "tut_step",
  "g_plant", "g_plan", "g_create", "g_game",
] as const;

const DICTIONARY: Array<[string, string, string]> = [
  ["sessions", "", "One row per opening of the game. No player id, no session id, no names, text or positions. Replaced on every build."],
  ["human_sessions", "", "sessions without scripted browsers (automated = 0). Use this unless you are checking the checks."],
  ["sessions", "session", "Row number in this file. Not stable between builds."],
  ["sessions", "player", "A number per player, in order of first visit, valid inside this file only (it can change between builds when a player is deleted). NULL for a visitor the game could not give a player. Use it to ask who came back; it identifies no one."],
  ["sessions", "day", "UTC day the session began (YYYY-MM-DD)."],
  ["sessions", "started_at", "When it began, ms since 1970 UTC."],
  ["sessions", "build", "Short commit the frontend was built from. Compare one build with the next to judge a change."],
  ["sessions", "visit", "Which visit this is on that browser, from 1. 1 = first time."],
  ["sessions", "entry", "ad (one of our ads on Google), world-link (a card or /w/ link) or direct."],
  ["sessions", "standalone", "1 = opened from the home screen as an installed app."],
  ["sessions", "automated", "1 = a scripted browser (our own checks)."],
  ["sessions", "os", "ios, android, mac, windows, chromeos, linux or other."],
  ["sessions", "browser", "safari, chrome, firefox, edge, samsung or other."],
  ["sessions", "touch", "1 = touch screen."],
  ["sessions", "vw", "Viewport width, CSS pixels."],
  ["sessions", "vh", "Viewport height, CSS pixels."],
  ["sessions", "dpr", "Device pixel ratio."],
  ["sessions", "cores", "Processor cores; 0 = unknown."],
  ["sessions", "memory", "Device memory in GB (Chrome only); 0 = unknown."],
  ["sessions", "visible_ms", "Time the page was visible: how long they stayed. A phone locking its screen stops the clock."],
  ["sessions", "t_ttfb", "ms from the start of the page load to its first byte. NULL = not reached (the same for every t_ column)."],
  ["sessions", "t_app", "ms to the app's first render."],
  ["sessions", "t_scene", "ms to the 3D scene being up: the first load."],
  ["sessions", "t_input", "ms to the first touch, click or key."],
  ["sessions", "t_move", "ms to the star first being 3 units from where it was at that first touch."],
  ["sessions", "t_world", "ms to first being inside a world. A card for a world lands inside it: count it as the player's own entry only when t_world > t_input. Origin is a world here since the 2026-12-31 build (a first-timer starts inside it), and was left out from 2026-12-28 until then."],
  ["sessions", "frames", "Frames counted while visible. Under 60, ignore the frame columns."],
  ["sessions", "frame_p50", "Median frame time, ms. 16.7 = 60 a second, 33 = 30."],
  ["sessions", "frame_p95", "95th-percentile frame time, ms. Over 34 = choppy."],
  ["sessions", "slow_share", "Share of frames slower than 50 ms, 0 to 1."],
  ["sessions", "stalls", "Freezes longer than a quarter second."],
  ["sessions", "first_frames", "Frames counted in the ten seconds after the scene came up."],
  ["sessions", "first_p50", "Median frame time in those ten seconds, ms."],
  ["sessions", "first_slow_share", "Share of slow frames in those ten seconds."],
  ["sessions", "q_setting", "Display quality chosen: auto, or a tier 0 to 3."],
  ["sessions", "q_tier", "The tier in use at the end."],
  ["sessions", "q_declines", "Times Auto stepped the quality down because frames were slow."],
  ["sessions", "rtt", "Median round trip to the game server, ms."],
  ["sessions", "ob_step", "Steps of the controls guide got through, 0 to 3."],
  ["sessions", "tut_step", "The furthest step of the required tutorial reached: 0 none seen, 1 walk, 2 sprint, 3 jump, 4 the gate, 5 a block, 6 the door, 7 flying, 8 finished."],
  ["sessions", "g_plant", "The guide to Plant a world, the furthest step in hand: 0 none this session, 1 save first, 2 out to space, 3 a spot and open Plant, 4 name it, 5 step inside, 6 finished (standing in the world they planted)."],
  ["sessions", "g_plan", "The guide to Plan: 0 none, 1 save first, 2 into a world of their own, 3 open Plan, 4 describe the land, 5 shape it, 6 finished (terrain shaped)."],
  ["sessions", "g_create", "The guide to Create: 0 none, 1 save first, 2 into a world of their own, 3 open Create, 4 describe one thing, 5 it is being made, 6 finished (an object made)."],
  ["sessions", "g_game", "The guide to Games: 0 none, 1 save first, 2 into a world of their own, 3 open Game, 4 set up and save, 5 finished (the world has a saved game)."],
  ["sessions", "ob_state", "showing, completed (entered a world), dismissed, or before (done on an earlier visit)."],
  ["sessions", "worlds", "Worlds entered this session."],
  ["sessions", "gl", "ok, none (no WebGL on the device) or crashed (the 3D scene fell back)."],
  ["daily_report", "", "The full report for each day it was built: json (every number) and markdown (a page to read). One row a day, kept."],
  ["daily_report", "day", "UTC day the report was built (the latest build of that day wins)."],
  ["daily_report", "window_days", "How many days back the report looks."],
  ["metrics", "", "The headline numbers of each day's report: (day, metric, value, n). n is how many sessions or players the value rests on; under 30, treat it as an anecdote."],
  ["metric", "sessions", "Sessions in the window (people, not scripts)."],
  ["metric", "players", "Distinct players in the window."],
  ["metric", "first_visits", "Sessions that were a first visit."],
  ["metric", "stay_median_s", "Median time in the game per session, seconds."],
  ["metric", "gone_within_10s", "Share of sessions shorter than 10 s."],
  ["metric", "gone_within_30s", "Share shorter than 30 s."],
  ["metric", "gone_within_60s", "Share shorter than a minute."],
  ["metric", "stayed_5min", "Share of sessions of five minutes or more."],
  ["metric", "came_back_7d", "Share of new players who came back on another day within a week (players first seen at least 8 days ago)."],
  ["metric", "came_back_next_day", "Share who came back the day after their first."],
  ["metric", "came_back_ever", "Share of new players seen on a second day at all."],
  ["metric", "first_visit_scene_up", "Share of first visits where the 3D scene came up."],
  ["metric", "first_visit_touched", "Share of first visits with any touch, click or key."],
  ["metric", "first_visit_moved", "Share of first visits where the star was moved."],
  ["metric", "first_visit_entered_world", "Share of first visits where the player entered a world themselves."],
  ["metric", "first_visit_seconds_to_move", "Median seconds from page load to first movement, first visits."],
  ["metric", "load_median_s", "Median seconds until the 3D scene is up."],
  ["metric", "load_p90_s", "The slowest tenth of loads take longer than this, seconds."],
  ["metric", "slow_load", "Share of loads over 8 s."],
  ["metric", "fps_median", "Median frames a second across sessions."],
  ["metric", "fps_first_10s_median", "The same for the first ten seconds."],
  ["metric", "choppy", "Share of sessions where one frame in twenty took over 34 ms."],
  ["metric", "no_webgl", "Share of sessions on a device with no WebGL."],
  ["metric", "crashed", "Share of sessions where the 3D scene crashed."],
  ["metric", "quality_stepped_down", "Share of sessions where Auto lowered the quality."],
  ["metric", "round_trip_median_ms", "Median round trip to the server, ms."],
  ["meta", "", "built_at, snapshot_at (when the game database was copied), schema, sessions."],
];

function has(db: SqlDb, table: string): boolean {
  return Boolean(db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

/** The headline numbers of a report, flat. */
export function metricsOf(i: Insights): Array<{ metric: string; value: number | null; n: number }> {
  const rate = (metric: string, r: Rate) => ({ metric, value: r.rate, n: r.of });
  const mid = (metric: string, s: Spread, pick: "p50" | "p90" = "p50") => ({ metric, value: s[pick], n: s.n });
  const step = (metric: string, at: number) => ({ metric, value: i.firstMinute.funnel[at].rate, n: i.firstMinute.sessions });
  const p = i.performance;
  return [
    { metric: "sessions", value: i.totals.sessions, n: i.totals.sessions },
    { metric: "players", value: i.totals.players, n: i.totals.sessions },
    { metric: "first_visits", value: i.totals.firstVisits, n: i.totals.sessions },
    mid("stay_median_s", i.stay.seconds),
    rate("gone_within_10s", i.stay.under10s),
    rate("gone_within_30s", i.stay.under30s),
    rate("gone_within_60s", i.stay.under60s),
    rate("stayed_5min", i.stay.over5min),
    rate("came_back_7d", i.retention.cameBackWithin7Days),
    rate("came_back_next_day", i.retention.cameBackNextDay),
    rate("came_back_ever", i.retention.everCameBack),
    step("first_visit_scene_up", 2),
    step("first_visit_touched", 3),
    step("first_visit_moved", 4),
    step("first_visit_entered_world", 5),
    { metric: "first_visit_seconds_to_move", value: i.firstMinute.funnel[4].medianSeconds, n: i.firstMinute.funnel[4].sessions },
    mid("load_median_s", p.loadSeconds),
    mid("load_p90_s", p.loadSeconds, "p90"),
    rate("slow_load", p.slowLoad),
    mid("fps_median", p.fps),
    mid("fps_first_10s_median", p.firstTenSecondsFps),
    rate("choppy", p.choppy),
    rate("no_webgl", p.noWebgl),
    rate("crashed", p.crashed),
    rate("quality_stepped_down", p.qualitySteppedDown),
    mid("round_trip_median_ms", p.roundTripMs),
  ];
}

/**
 * Bring `target` up to date from `source` (a copy of universe.db). `target` keeps its history
 * (daily_report, metrics); its sessions are replaced. Returns what it wrote.
 */
export function buildInsightsDb(source: SqlDb, target: SqlDb, opts: { now?: number; days?: number; snapshotAt?: string } = {}): { sessions: number; day: string } {
  const now = opts.now ?? Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  target.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS daily_report (day TEXT PRIMARY KEY, window_days INTEGER NOT NULL, built_at TEXT NOT NULL, json TEXT NOT NULL, markdown TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS metrics (day TEXT NOT NULL, metric TEXT NOT NULL, value REAL, n INTEGER NOT NULL, PRIMARY KEY (day, metric));
    DROP VIEW IF EXISTS human_sessions;
    DROP TABLE IF EXISTS sessions;
    DROP TABLE IF EXISTS dictionary;
    CREATE TABLE dictionary (tbl TEXT NOT NULL, col TEXT NOT NULL, meaning TEXT NOT NULL, PRIMARY KEY (tbl, col));
    CREATE TABLE sessions (
      session INTEGER PRIMARY KEY, player INTEGER, day TEXT NOT NULL, started_at INTEGER NOT NULL,
      build TEXT, visit INTEGER, entry TEXT, standalone INTEGER, automated INTEGER, os TEXT, browser TEXT,
      touch INTEGER, vw INTEGER, vh INTEGER, dpr REAL, cores INTEGER, memory REAL, visible_ms INTEGER,
      t_ttfb INTEGER, t_app INTEGER, t_scene INTEGER, t_input INTEGER, t_move INTEGER, t_world INTEGER,
      frames INTEGER, frame_p50 REAL, frame_p95 REAL, slow_share REAL, stalls INTEGER,
      first_frames INTEGER, first_p50 REAL, first_slow_share REAL,
      q_setting TEXT, q_tier INTEGER, q_declines INTEGER, rtt INTEGER, ob_step INTEGER, ob_state TEXT, worlds INTEGER, gl TEXT, tut_step INTEGER,
      g_plant INTEGER, g_plan INTEGER, g_create INTEGER, g_game INTEGER
    );
    CREATE INDEX idx_sessions_day ON sessions(day);
    CREATE INDEX idx_sessions_player ON sessions(player);
    CREATE VIEW human_sessions AS SELECT * FROM sessions WHERE automated = 0;
  `);
  const word = target.prepare("INSERT INTO dictionary (tbl, col, meaning) VALUES (?, ?, ?)");
  for (const row of DICTIONARY) word.run(...row);

  // Sessions, with the ids left behind: a player becomes a number in order of first visit
  let sessions = 0;
  if (has(source, "play_sessions")) {
    // A snapshot taken before a column existed (the hour a build that adds one is deployed) reads as "not known" there
    const there = new Set((source.prepare("PRAGMA table_info(play_sessions)").all() as { name: string }[]).map((c) => c.name));
    const rows = source.prepare(`SELECT player_id, first_at, ${COPIED.map((c) => (there.has(c) ? c : `NULL AS ${c}`)).join(", ")} FROM play_sessions ORDER BY first_at, sid`).all() as Array<Record<string, unknown>>;
    const numbers = new Map<string, number>();
    const add = target.prepare(`INSERT INTO sessions (player, day, started_at, ${COPIED.join(", ")}) VALUES (?, ?, ?, ${COPIED.map(() => "?").join(", ")})`);
    target.exec("BEGIN");
    for (const r of rows) {
      const id = r.player_id as string | null;
      if (id && !numbers.has(id)) numbers.set(id, numbers.size + 1);
      const at = Number(r.first_at);
      add.run(id ? numbers.get(id)! : null, new Date(at).toISOString().slice(0, 10), at, ...COPIED.map((c) => r[c] ?? null));
      sessions++;
    }
    target.exec("COMMIT");
  }

  // Today's report and its headline numbers. Built again within a day, the later one wins.
  const report = buildInsights(source, { now, days: opts.days ?? 30 });
  target.prepare("INSERT INTO daily_report (day, window_days, built_at, json, markdown) VALUES (?, ?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET window_days = excluded.window_days, built_at = excluded.built_at, json = excluded.json, markdown = excluded.markdown")
    .run(day, report.window.days, report.generatedAt, JSON.stringify(report), renderInsights(report));
  const put = target.prepare("INSERT INTO metrics (day, metric, value, n) VALUES (?, ?, ?, ?) ON CONFLICT(day, metric) DO UPDATE SET value = excluded.value, n = excluded.n");
  for (const m of metricsOf(report)) put.run(day, m.metric, m.value, m.n);

  const meta = target.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  meta.run("schema", String(INSIGHTS_DB_SCHEMA));
  meta.run("built_at", new Date(now).toISOString());
  meta.run("snapshot_at", opts.snapshotAt ?? "unknown");
  meta.run("sessions", String(sessions));
  return { sessions, day };
}

/** The oldest day a build may still be read as fresh; the server says so past it. */
export const STALE_AFTER_MS = 2 * DAY;

// ── The job ──────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const sourcePath = process.env.SOURCE ?? "/backups/latest.db.gz";
  const targetPath = process.env.TARGET ?? "/insights/insights.db";
  const metaPath = process.env.SNAPSHOT_META ?? join(dirname(sourcePath), "latest.json");
  if (!existsSync(sourcePath)) throw new Error(`no snapshot at ${sourcePath} yet`);
  const { default: Database } = await import("better-sqlite3");
  const work = join(tmpdir(), `insights-build-${process.pid}`);
  mkdirSync(work, { recursive: true });
  try {
    // The snapshot, unpacked beside nothing that matters
    const copy = join(work, "universe.db");
    if (sourcePath.endsWith(".gz")) await pipeline(createReadStream(sourcePath), createGunzip(), createWriteStream(copy));
    else copyFileSync(sourcePath, copy);
    // Build on a copy of the current insights file, then swap it in whole: a reader never sees half a build
    mkdirSync(dirname(targetPath), { recursive: true });
    const next = `${targetPath}.next`;
    rmSync(next, { force: true });
    if (existsSync(targetPath)) copyFileSync(targetPath, next);
    let snapshotAt: string | undefined;
    try { snapshotAt = JSON.parse(readFileSync(metaPath, "utf8")).createdAt; } catch { /* no meta file */ }
    const source = new Database(copy, { readonly: true });
    const target = new Database(next);
    target.pragma("journal_mode = DELETE");
    const out = buildInsightsDb(source, target, { snapshotAt });
    target.exec("VACUUM");
    source.close();
    target.close();
    renameSync(next, targetPath);
    // Counts only: this log is read by people who run the server, and holds no figures about players
    console.log(`[insights] built ${targetPath} for ${out.day} from the snapshot of ${snapshotAt ?? "unknown"}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error("[insights] build failed:", err instanceof Error ? err.message : err); process.exit(1); });
}
