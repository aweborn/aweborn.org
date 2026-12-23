/**
 * Insights (Alex, 2026-12-23): the game's own numbers, read back as feedback.
 *
 * Reads the sync database and answers, in counts and rates only:
 *   - do people stay, and for how long (session length, coming back another day)
 *   - how far through the first minute a first-time player gets
 *   - how the first load, the frames and the connection were on their device
 *   - whether a slow device or a slow load goes with leaving sooner
 *   - the same per build of the game, so a change can be judged by the week after it
 *
 * No player ids, session ids or names ever leave this file: every output is a count, a rate or
 * a percentile. Scripted browsers (`automated`) are left out. A group smaller than SMALL_N is
 * still shown, marked `thin`, because early on every group is small; treat those as anecdotes.
 *
 *   GET /api/admin/insights?days=30          admin token; JSON
 *   npm run insights -- --db <path> [--days 30] [--json] [--public]     on a copy of the database
 *
 * `--public` is the form committed to the repository each day by .github/workflows/insights.yml
 * (docs/insights/): small groups are withheld, see `publicInsights`.
 *
 * `baseline` is what could already be said before sessions were recorded, from tables that
 * existed (characters, flight samples, awe, the World Index): rough, and the only "before".
 *
 * Pure SQL over the minimal db interface (better-sqlite3 in the service, node:sqlite in tests).
 */
import { pathToFileURL } from "node:url";
import type { SqlDb } from "./build-requests.js";

const DAY = 24 * 3600_000;
/** Below this many sessions or players a number is an anecdote, not a rate. */
export const SMALL_N = 30;
/** A session is "choppy" when one frame in twenty took longer than this (under 30 a second). */
export const CHOPPY_P95_MS = 34;
/** A first load is "slow" past this. */
export const SLOW_LOAD_MS = 8000;
/** A gap this long in a character's flight samples starts a new sitting (baseline only). */
const SITTING_GAP_MS = 5 * 60_000;

interface Row {
  player_id: string | null; first_at: number; build: string; visit: number; entry: string;
  os: string; touch: number; visible_ms: number;
  t_app: number | null; t_scene: number | null; t_input: number | null; t_move: number | null; t_world: number | null;
  frames: number; frame_p50: number | null; frame_p95: number | null; slow_share: number | null; stalls: number;
  first_frames: number; first_p50: number | null;
  q_declines: number; rtt: number | null; ob_step: number; ob_state: string; worlds: number; gl: string;
}

export interface Spread { n: number; p25: number | null; p50: number | null; p75: number | null; p90: number | null }
export interface Rate { n: number; of: number; rate: number | null; thin: boolean }
interface Step { step: string; sessions: number; rate: number | null; medianSeconds: number | null }
interface Group { group: string; sessions: number; thin: boolean; loadSeconds: Spread; fps: Spread; choppy: Rate; staySeconds: Spread; moved: Rate }

export interface Insights {
  generatedAt: string;
  window: { days: number; from: string; to: string };
  totals: { sessions: number; players: number; sessionsWithoutPlayer: number; firstVisits: number; automatedLeftOut: number; thin: boolean };
  stay: { seconds: Spread; under10s: Rate; under30s: Rate; under60s: Rate; over5min: Rate };
  retention: { cohort: number; cameBackWithin7Days: Rate; cameBackNextDay: Rate; everCameBack: Rate; note: string };
  firstMinute: { sessions: number; thin: boolean; arrivedInsideAWorldByLink: number; funnel: Step[]; guide: { step1: Rate; step2: Rate; step3: Rate; completed: Rate; dismissed: Rate } };
  everyone: { funnel: Step[] };
  performance: {
    loadSeconds: Spread; fps: Spread; firstTenSecondsFps: Spread; choppy: Rate; slowLoad: Rate; noWebgl: Rate; crashed: Rate;
    qualitySteppedDown: Rate; roundTripMs: Spread; byDevice: Group[];
  };
  performanceAndStaying: { smooth: Group; choppy: Group; fastLoad: Group; slowLoad: Group; note: string };
  byBuild: Group[];
  byDay: Array<{ day: string; sessions: number; players: number; newPlayers: number; medianStaySeconds: number | null }>;
  baseline: Record<string, number | string | null>;
  caveats: string[];
}

const quantile = (sorted: number[], p: number): number | null => {
  if (sorted.length === 0) return null;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};
const round = (v: number | null, digits = 1): number | null => (v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits);
function spread(values: Array<number | null>, scale = 1, digits = 1): Spread {
  const s = values.filter((v): v is number => v !== null && Number.isFinite(v)).map((v) => v * scale).sort((a, b) => a - b);
  return { n: s.length, p25: round(quantile(s, 0.25), digits), p50: round(quantile(s, 0.5), digits), p75: round(quantile(s, 0.75), digits), p90: round(quantile(s, 0.9), digits) };
}
const rate = (n: number, of: number): Rate => ({ n, of, rate: of === 0 ? null : round(n / of, 3), thin: of < SMALL_N });
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const fpsOf = (frameMs: number | null): number | null => (frameMs && frameMs > 0 ? Math.min(240, 1000 / frameMs) : null);

function funnel(rows: Row[]): Step[] {
  const steps: Array<[string, (r: Row) => number | null]> = [
    ["opened the page", () => 0],
    ["app on screen", (r) => r.t_app],
    ["3D scene up", (r) => r.t_scene],
    ["touched or pressed something", (r) => r.t_input],
    ["moved the star", (r) => r.t_move],
    // A card for a world lands inside it before anything is touched: that is an arrival, not an entry
    ["entered a world themselves", (r) => (r.t_world !== null && r.t_input !== null && r.t_world > r.t_input ? r.t_world : null)],
  ];
  return steps.map(([step, at]) => {
    const times = rows.map(at).filter((v): v is number => v !== null).sort((a, b) => a - b);
    const median = quantile(times, 0.5);
    return { step, sessions: times.length, rate: rows.length ? round(times.length / rows.length, 3) : null, medianSeconds: median === null ? null : round(median / 1000, 1) };
  });
}

function group(name: string, rows: Row[]): Group {
  return {
    group: name,
    sessions: rows.length,
    thin: rows.length < SMALL_N,
    loadSeconds: spread(rows.map((r) => r.t_scene), 1 / 1000),
    fps: spread(rows.filter((r) => r.frames >= 60).map((r) => fpsOf(r.frame_p50)), 1, 0),
    choppy: rate(rows.filter((r) => r.frames >= 60 && (r.frame_p95 ?? 0) > CHOPPY_P95_MS).length, rows.filter((r) => r.frames >= 60).length),
    staySeconds: spread(rows.map((r) => r.visible_ms), 1 / 1000, 0),
    moved: rate(rows.filter((r) => r.t_move !== null).length, rows.length),
  };
}

function has(db: SqlDb, table: string): boolean {
  return Boolean(db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

/** What the older tables can say about staying and coming back. Each line is skipped if its table isn't there. */
function baseline(db: SqlDb, now: number): Record<string, number | string | null> {
  const out: Record<string, number | string | null> = {};
  const one = (sql: string, ...p: unknown[]): number => Number((db.prepare(sql).get(...p) as { n: number } | undefined)?.n ?? 0);
  if (has(db, "character")) {
    out.charactersEver = one("SELECT COUNT(*) AS n FROM character");
    out.charactersLast30Days = one("SELECT COUNT(*) AS n FROM character WHERE createdAt >= ?", now - 30 * DAY);
    const firstAt = one("SELECT MIN(createdAt) AS n FROM character");
    out.firstCharacterDay = firstAt ? dayOf(firstAt) : null;
  }
  if (has(db, "flight_samples")) {
    // Flight samples are kept 14 days, in space only: who flew, in how many sittings, for how long
    const rows = db.prepare("SELECT player_id AS p, t FROM flight_samples ORDER BY player_id, t").all() as Array<{ p: string; t: number }>;
    const sittings: number[] = [];
    const days = new Map<string, Set<string>>();
    let start = 0, last = 0, who = "";
    for (const r of rows) {
      if (r.p !== who || r.t - last > SITTING_GAP_MS) {
        if (who) sittings.push(last - start);
        start = r.t;
        who = r.p;
      }
      last = r.t;
      if (!days.has(r.p)) days.set(r.p, new Set());
      days.get(r.p)!.add(dayOf(r.t));
    }
    if (who) sittings.push(last - start);
    out.flew14Days_characters = days.size;
    out.flew14Days_sittings = sittings.length;
    const medianSitting = quantile(sittings.sort((a, b) => a - b), 0.5);
    out.flew14Days_medianSittingSeconds = medianSitting === null ? null : Math.round(medianSitting / 1000);
    out.flew14Days_sittingsUnder30s = sittings.filter((s) => s < 30_000).length;
    out.flew14Days_charactersOnTwoDaysOrMore = [...days.values()].filter((d) => d.size >= 2).length;
  }
  if (has(db, "xp_event")) {
    const rows = db.prepare("SELECT character_id AS p, COUNT(DISTINCT strftime('%Y-%m-%d', at / 1000, 'unixepoch')) AS d FROM xp_event GROUP BY character_id").all() as Array<{ p: string; d: number }>;
    out.earnedAwe_characters = rows.length;
    out.earnedAwe_onTwoDaysOrMore = rows.filter((r) => Number(r.d) >= 2).length;
  }
  if (has(db, "world_index")) {
    const rows = db.prepare("SELECT COUNT(*) AS n FROM world_index GROUP BY accountId").all() as Array<{ n: number }>;
    out.foundAWorld_accounts = rows.length;
    out.foundThreeWorldsOrMore_accounts = rows.filter((r) => Number(r.n) >= 3).length;
  }
  if (has(db, "matches")) out.matchesEver = one("SELECT COUNT(*) AS n FROM matches");
  if (has(db, "plan_sessions")) out.planningSessionsEver = one("SELECT COUNT(*) AS n FROM plan_sessions");
  return out;
}

export function buildInsights(db: SqlDb, opts: { now?: number; days?: number } = {}): Insights {
  const now = opts.now ?? Date.now();
  const days = Math.min(400, Math.max(1, Math.round(opts.days ?? 30)));
  const from = now - days * DAY;
  const exists = has(db, "play_sessions");
  const all = exists
    ? (db.prepare(`SELECT player_id, first_at, build, visit, entry, os, touch, visible_ms, t_app, t_scene, t_input, t_move, t_world,
        frames, frame_p50, frame_p95, slow_share, stalls, first_frames, first_p50, q_declines, rtt, ob_step, ob_state, worlds, gl
        FROM play_sessions WHERE automated = 0 ORDER BY first_at`).all() as Row[])
    : [];
  const automated = exists ? Number((db.prepare("SELECT COUNT(*) AS n FROM play_sessions WHERE automated = 1 AND first_at >= ?").get(from) as { n: number }).n) : 0;
  const rows = all.filter((r) => r.first_at >= from);
  const first = rows.filter((r) => r.visit === 1);
  const players = new Set(rows.map((r) => r.player_id).filter(Boolean));

  // Coming back: a player's first day ever (not just in the window), and the days they were seen after it
  const seen = new Map<string, number[]>();
  for (const r of all) if (r.player_id) (seen.get(r.player_id) ?? seen.set(r.player_id, []).get(r.player_id)!).push(r.first_at);
  let cohort = 0, within7 = 0, nextDay = 0, ever = 0, everOf = 0;
  for (const times of seen.values()) {
    const start = times[0];
    if (start < from) continue;
    const startDay = Math.floor(start / DAY);
    const later = times.map((t) => Math.floor(t / DAY) - startDay).filter((d) => d >= 1);
    everOf++;
    if (later.length) ever++;
    if (now - start < 8 * DAY) continue; // hasn't had a full week yet
    cohort++;
    if (later.some((d) => d <= 7)) within7++;
    if (later.includes(1)) nextDay++;
  }

  const measured = rows.filter((r) => r.frames >= 60);
  const loaded = rows.filter((r) => r.t_scene !== null);
  const byKey = (key: (r: Row) => string): Group[] => {
    const m = new Map<string, Row[]>();
    for (const r of rows) (m.get(key(r)) ?? m.set(key(r), []).get(key(r))!).push(r);
    return [...m.entries()].map(([k, v]) => group(k, v)).sort((a, b) => b.sessions - a.sessions);
  };
  const firstSeenDay = new Map<string, string>();
  for (const [p, times] of seen) firstSeenDay.set(p, dayOf(times[0]));
  const dayMap = new Map<string, Row[]>();
  for (const r of rows) (dayMap.get(dayOf(r.first_at)) ?? dayMap.set(dayOf(r.first_at), []).get(dayOf(r.first_at))!).push(r);
  // Builds in the order they first appeared, newest last
  const buildOrder = new Map<string, number>();
  for (const r of rows) if (!buildOrder.has(r.build)) buildOrder.set(r.build, r.first_at);

  const caveats: string[] = [];
  if (!exists || rows.length === 0) caveats.push("No sessions recorded in this window yet. Session recording began 2026-12-23; the baseline below is all there is for earlier play.");
  else if (rows.length < SMALL_N) caveats.push(`Only ${rows.length} sessions in this window. Under ${SMALL_N}, read every number here as an anecdote.`);
  caveats.push("A session ends when the page is hidden or closed, so a phone that locks its screen ends one. Length is time visible, not time since opening.");
  caveats.push("Coming back is counted per character. A player who clears their browser, or plays on a second device without signing in, looks like a new player.");
  caveats.push("\"Choppy\" and \"slow load\" going with shorter stays does not show that one causes the other: an old phone and an impatient moment can travel together.");

  return {
    generatedAt: new Date(now).toISOString(),
    window: { days, from: dayOf(from), to: dayOf(now) },
    totals: { sessions: rows.length, players: players.size, sessionsWithoutPlayer: rows.filter((r) => !r.player_id).length, firstVisits: first.length, automatedLeftOut: automated, thin: rows.length < SMALL_N },
    stay: {
      seconds: spread(rows.map((r) => r.visible_ms), 1 / 1000, 0),
      under10s: rate(rows.filter((r) => r.visible_ms < 10_000).length, rows.length),
      under30s: rate(rows.filter((r) => r.visible_ms < 30_000).length, rows.length),
      under60s: rate(rows.filter((r) => r.visible_ms < 60_000).length, rows.length),
      over5min: rate(rows.filter((r) => r.visible_ms >= 300_000).length, rows.length),
    },
    retention: {
      cohort,
      cameBackWithin7Days: rate(within7, cohort),
      cameBackNextDay: rate(nextDay, cohort),
      everCameBack: rate(ever, everOf),
      note: "The cohort is players first seen in the window at least 8 days ago, so each has had a full week to come back. \"Ever\" counts every player first seen in the window.",
    },
    firstMinute: {
      sessions: first.length,
      thin: first.length < SMALL_N,
      arrivedInsideAWorldByLink: first.filter((r) => r.t_world !== null && (r.t_input === null || r.t_world <= r.t_input)).length,
      funnel: funnel(first),
      guide: {
        step1: rate(first.filter((r) => r.ob_step >= 1).length, first.length),
        step2: rate(first.filter((r) => r.ob_step >= 2).length, first.length),
        step3: rate(first.filter((r) => r.ob_step >= 3).length, first.length),
        completed: rate(first.filter((r) => r.ob_state === "completed").length, first.length),
        dismissed: rate(first.filter((r) => r.ob_state === "dismissed").length, first.length),
      },
    },
    everyone: { funnel: funnel(rows) },
    performance: {
      loadSeconds: spread(rows.map((r) => r.t_scene), 1 / 1000),
      fps: spread(measured.map((r) => fpsOf(r.frame_p50)), 1, 0),
      firstTenSecondsFps: spread(rows.filter((r) => r.first_frames >= 30).map((r) => fpsOf(r.first_p50)), 1, 0),
      choppy: rate(measured.filter((r) => (r.frame_p95 ?? 0) > CHOPPY_P95_MS).length, measured.length),
      slowLoad: rate(loaded.filter((r) => r.t_scene! > SLOW_LOAD_MS).length, loaded.length),
      noWebgl: rate(rows.filter((r) => r.gl === "none").length, rows.length),
      crashed: rate(rows.filter((r) => r.gl === "crashed").length, rows.length),
      qualitySteppedDown: rate(rows.filter((r) => r.q_declines > 0).length, rows.length),
      roundTripMs: spread(rows.map((r) => r.rtt), 1, 0),
      byDevice: byKey((r) => `${r.os} ${r.touch ? "touch" : "no touch"}`),
    },
    performanceAndStaying: {
      smooth: group("smooth frames", measured.filter((r) => (r.frame_p95 ?? 0) <= CHOPPY_P95_MS)),
      choppy: group("choppy frames", measured.filter((r) => (r.frame_p95 ?? 0) > CHOPPY_P95_MS)),
      fastLoad: group(`scene up within ${SLOW_LOAD_MS / 1000} s`, loaded.filter((r) => r.t_scene! <= SLOW_LOAD_MS)),
      slowLoad: group(`scene took longer than ${SLOW_LOAD_MS / 1000} s`, loaded.filter((r) => r.t_scene! > SLOW_LOAD_MS)),
      note: `Choppy: one frame in twenty slower than ${CHOPPY_P95_MS} ms. Sessions with under 60 frames counted are left out of the frame groups.`,
    },
    byBuild: byKey((r) => r.build).sort((a, b) => (buildOrder.get(b.group) ?? 0) - (buildOrder.get(a.group) ?? 0)).slice(0, 12),
    byDay: [...dayMap.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, v]) => {
      const ps = new Set(v.map((r) => r.player_id).filter((p): p is string => Boolean(p)));
      return { day, sessions: v.length, players: ps.size, newPlayers: [...ps].filter((p) => firstSeenDay.get(p) === day).length, medianStaySeconds: spread(v.map((r) => r.visible_ms), 1 / 1000, 0).p50 };
    }),
    baseline: baseline(db, now),
    caveats,
  };
}

// ── The form that may be published ───────────────────────────────────

/** In the published form, a group with fewer sessions than this is counted and not described. */
export const MIN_PUBLIC_GROUP = 5;

/**
 * The same report with small groups withheld, for the copy that is committed to the (public)
 * repository. With a handful of sessions a "group" can be one person's afternoon: their device,
 * how long they stayed. Totals stay; any spread, device group, build group or day built on fewer
 * than `min` sessions is blanked or folded into a count.
 */
export function publicInsights(i: Insights, min = MIN_PUBLIC_GROUP): Insights {
  const blank: Spread = { n: 0, p25: null, p50: null, p75: null, p90: null };
  const sp = (s: Spread): Spread => (s.n < min ? { ...blank, n: s.n } : s);
  const rt = (r: Rate): Rate => (r.of < min ? { n: 0, of: r.of, rate: null, thin: true } : r);
  const grp = (g: Group): Group => (g.sessions < min
    ? { group: g.group, sessions: g.sessions, thin: true, loadSeconds: blank, fps: blank, choppy: rt({ ...g.choppy, of: 0 }), staySeconds: blank, moved: rt({ ...g.moved, of: 0 }) }
    : { ...g, loadSeconds: sp(g.loadSeconds), fps: sp(g.fps), choppy: rt(g.choppy), staySeconds: sp(g.staySeconds), moved: rt(g.moved) });
  const fold = (groups: Group[]): Group[] => {
    const kept = groups.filter((g) => g.sessions >= min).map(grp);
    const small = groups.filter((g) => g.sessions < min);
    if (small.length) kept.push(grp({ ...small[0], group: `${small.length} smaller group${small.length === 1 ? "" : "s"}`, sessions: small.reduce((n, g) => n + g.sessions, 0) }));
    return kept.map((g) => (g.group.includes("smaller group") ? { ...g, loadSeconds: blank, fps: blank, staySeconds: blank, choppy: { n: 0, of: 0, rate: null, thin: true }, moved: { n: 0, of: 0, rate: null, thin: true } } : g));
  };
  const steps = (f: Step[], of: number): Step[] => (of < min ? f.map((s) => ({ step: s.step, sessions: 0, rate: null, medianSeconds: null })) : f.map((s) => ({ ...s, medianSeconds: s.sessions < min ? null : s.medianSeconds })));
  const days = i.byDay.filter((d) => d.sessions >= min);
  const p = i.performance, ps = i.performanceAndStaying, g = i.firstMinute.guide;
  return {
    ...i,
    stay: { seconds: sp(i.stay.seconds), under10s: rt(i.stay.under10s), under30s: rt(i.stay.under30s), under60s: rt(i.stay.under60s), over5min: rt(i.stay.over5min) },
    retention: { ...i.retention, cameBackWithin7Days: rt(i.retention.cameBackWithin7Days), cameBackNextDay: rt(i.retention.cameBackNextDay), everCameBack: rt(i.retention.everCameBack) },
    firstMinute: {
      ...i.firstMinute,
      arrivedInsideAWorldByLink: i.firstMinute.sessions < min ? 0 : i.firstMinute.arrivedInsideAWorldByLink,
      funnel: steps(i.firstMinute.funnel, i.firstMinute.sessions),
      guide: { step1: rt(g.step1), step2: rt(g.step2), step3: rt(g.step3), completed: rt(g.completed), dismissed: rt(g.dismissed) },
    },
    everyone: { funnel: steps(i.everyone.funnel, i.totals.sessions) },
    performance: {
      loadSeconds: sp(p.loadSeconds), fps: sp(p.fps), firstTenSecondsFps: sp(p.firstTenSecondsFps), choppy: rt(p.choppy), slowLoad: rt(p.slowLoad),
      noWebgl: rt(p.noWebgl), crashed: rt(p.crashed), qualitySteppedDown: rt(p.qualitySteppedDown), roundTripMs: sp(p.roundTripMs), byDevice: fold(p.byDevice),
    },
    performanceAndStaying: { ...ps, smooth: grp(ps.smooth), choppy: grp(ps.choppy), fastLoad: grp(ps.fastLoad), slowLoad: grp(ps.slowLoad) },
    byBuild: fold(i.byBuild),
    byDay: days,
    caveats: [
      `Published form: anything built on fewer than ${min} sessions is withheld (shown as n/a), and ${i.byDay.length - days.length} day(s) with fewer than ${min} sessions are left out of the daily table.`,
      ...i.caveats,
    ],
  };
}

// ── A page a person can read ─────────────────────────────────────────

const pct = (r: Rate): string => (r.rate === null ? "n/a" : `${Math.round(r.rate * 100)}% (${r.n} of ${r.of})${r.thin ? " ⚠︎" : ""}`);
const sp = (s: Spread, unit: string): string => (s.p50 === null ? "n/a" : `${s.p50}${unit} median (middle half ${s.p25} to ${s.p75}${unit}, slowest tenth past ${s.p90}${unit}; n=${s.n})`);

export function renderInsights(i: Insights): string {
  const out: string[] = [];
  const line = (s = "") => out.push(s);
  const steps = (f: Step[]) => {
    line("| Step | Sessions | Share | Median time |");
    line("| --- | --- | --- | --- |");
    for (const s of f) line(`| ${s.step} | ${s.sessions} | ${s.rate === null ? "n/a" : `${Math.round(s.rate * 100)}%`} | ${s.medianSeconds === null ? "" : `${s.medianSeconds} s`} |`);
  };
  const groups = (g: Group[]) => {
    line("| Group | Sessions | Scene up | Frames a second | Choppy | Stayed | Moved the star |");
    line("| --- | --- | --- | --- | --- | --- | --- |");
    for (const x of g) line(`| ${x.group}${x.thin ? " ⚠︎" : ""} | ${x.sessions} | ${x.loadSeconds.p50 ?? "n/a"} s | ${x.fps.p50 ?? "n/a"} | ${pct(x.choppy)} | ${x.staySeconds.p50 ?? "n/a"} s | ${pct(x.moved)} |`);
  };
  line(`# Aweborn insights, ${i.window.from} to ${i.window.to}`);
  line();
  line(`Generated ${i.generatedAt}. ${i.totals.sessions} sessions by ${i.totals.players} players (${i.totals.sessionsWithoutPlayer} sessions with no player; ${i.totals.automatedLeftOut} scripted sessions left out). ⚠︎ marks a group under ${SMALL_N}: an anecdote, not a rate.`);
  line();
  line("## Do people stay");
  line();
  line(`- Time in the game per session: ${sp(i.stay.seconds, " s")}`);
  line(`- Gone within 10 s: ${pct(i.stay.under10s)}; within 30 s: ${pct(i.stay.under30s)}; within a minute: ${pct(i.stay.under60s)}`);
  line(`- Stayed five minutes or more: ${pct(i.stay.over5min)}`);
  line(`- Came back within a week: ${pct(i.retention.cameBackWithin7Days)}; the next day: ${pct(i.retention.cameBackNextDay)}; ever: ${pct(i.retention.everCameBack)}`);
  line();
  line(`## The first minute (first visits only, ${i.firstMinute.sessions}${i.firstMinute.thin ? " ⚠︎" : ""})`);
  line();
  steps(i.firstMinute.funnel);
  line();
  line(`${i.firstMinute.arrivedInsideAWorldByLink} of these arrived inside a world from a card or link, without flying there.`);
  line();
  const g = i.firstMinute.guide;
  line(`Controls guide: steered ${pct(g.step1)}, flew ${pct(g.step2)}, entered a world ${pct(g.step3)}; finished it ${pct(g.completed)}, closed it ${pct(g.dismissed)}.`);
  line();
  line("## How it ran on their device");
  line();
  const p = i.performance;
  line(`- Until the 3D scene is up: ${sp(p.loadSeconds, " s")}. Slow loads (past ${SLOW_LOAD_MS / 1000} s): ${pct(p.slowLoad)}`);
  line(`- Frames a second: ${sp(p.fps, "")}. In the first ten seconds: ${sp(p.firstTenSecondsFps, "")}`);
  line(`- Choppy sessions: ${pct(p.choppy)}. Auto quality stepped down: ${pct(p.qualitySteppedDown)}`);
  line(`- No WebGL: ${pct(p.noWebgl)}. Scene crashed: ${pct(p.crashed)}`);
  line(`- Round trip to the server: ${sp(p.roundTripMs, " ms")}`);
  line();
  groups(p.byDevice);
  line();
  line("## Does a slow device go with leaving");
  line();
  const ps = i.performanceAndStaying;
  groups([ps.smooth, ps.choppy, ps.fastLoad, ps.slowLoad]);
  line();
  line(ps.note);
  line();
  line("## By build (newest first)");
  line();
  groups(i.byBuild);
  line();
  line("## By day");
  line();
  line("| Day | Sessions | Players | New players | Median stay |");
  line("| --- | --- | --- | --- | --- |");
  for (const d of i.byDay) line(`| ${d.day} | ${d.sessions} | ${d.players} | ${d.newPlayers} | ${d.medianStaySeconds ?? "n/a"} s |`);
  line();
  line("## Before sessions were recorded (from older tables)");
  line();
  for (const [k, v] of Object.entries(i.baseline)) line(`- ${k}: ${v ?? "n/a"}`);
  line();
  line("## Read with care");
  line();
  for (const c of i.caveats) line(`- ${c}`);
  return out.join("\n") + "\n";
}

// ── Command line: on a copy of the database, never as a heavy query against the live one ──

async function main(argv: string[]): Promise<void> {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const path = arg("--db") ?? process.env.DB_PATH;
  if (!path) { console.error("usage: npm run insights -- --db <universe.db> [--days 30] [--json] [--public]"); process.exit(2); }
  const { default: Database } = await import("better-sqlite3");
  const db = new Database(path, { readonly: true, fileMustExist: true });
  const report = buildInsights(db, { days: Number(arg("--days") ?? 30) });
  const out = argv.includes("--public") ? publicInsights(report) : report;
  process.stdout.write(argv.includes("--json") ? JSON.stringify(out, null, 2) + "\n" : renderInsights(out));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main(process.argv.slice(2));
