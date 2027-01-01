/**
 * Play sessions (Alex, 2026-12-23): how long people stay, how the first load and the frames
 * went on their device, and how far through the first minute they got. One row per opening of
 * the game; the client reports the same `sid` again as the session goes on and the row keeps
 * the latest numbers. The report itself is shared/session-report.ts.
 *
 *   POST /api/telemetry/session   the report as text/plain JSON (a closing tab can't wait for a preflight)
 *
 * A session with a signed-in or anonymous player carries the character id, which is what makes
 * "did they come back another day" answerable. A guest with no session at all still gets a row,
 * with no player: the people who leave in the first seconds are exactly the ones who never get
 * a session cookie.
 *
 * Bounded: one write per `sid` per MIN_GAP_MS, a cap on new sessions per minute, rows deleted
 * after RETENTION_MS. Deleting a player deletes their rows (erase-player.ts). Read only in
 * aggregate, by insights.ts. The Privacy page says what is kept, for how long and why.
 */
import { deviceFamily, type SessionReport } from "../../../shared/session-report.js";
import type { SqlDb } from "./build-requests.js";

/** About 13 months: long enough to compare a month with the same month a year on. */
export const RETENTION_MS = 400 * 24 * 3600_000;
/** The client reports every 30 s and on hide; anything much faster is a bug or a flood. */
export const MIN_GAP_MS = 1500;
/** New sessions accepted per minute, all players together. A card event is a few hundred. */
export const MAX_NEW_PER_MIN = 1500;
const PRUNE_EVERY_MS = 3600_000;

export type ReportOutcome = "saved" | "too_soon" | "busy" | "not_yours";

/** One column per making tool's guide, in the order of `shared/guides.ts` → GUIDE_TOOLS. */
const GUIDE_COLUMNS = ["g_plant", "g_plan", "g_create", "g_game"] as const;

export class PlaySessions {
  private windowStart = 0;
  private newInWindow = 0;
  private lastPrune = 0;
  private refused = 0;

  constructor(private readonly db: SqlDb, private readonly now: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS play_sessions (
        sid TEXT PRIMARY KEY,
        player_id TEXT,                 -- the character; NULL for a guest with no session
        first_at INTEGER NOT NULL,      -- server time of the first report, minus the time already visible
        last_at INTEGER NOT NULL,       -- server time of the latest report
        reports INTEGER NOT NULL,
        build TEXT NOT NULL, visit INTEGER NOT NULL, entry TEXT NOT NULL,
        standalone INTEGER NOT NULL, automated INTEGER NOT NULL,
        os TEXT NOT NULL, browser TEXT NOT NULL,
        touch INTEGER NOT NULL, vw INTEGER NOT NULL, vh INTEGER NOT NULL, dpr REAL NOT NULL,
        cores INTEGER NOT NULL, memory REAL NOT NULL,
        visible_ms INTEGER NOT NULL,
        t_ttfb INTEGER, t_app INTEGER, t_scene INTEGER, t_input INTEGER, t_move INTEGER, t_world INTEGER,
        frames INTEGER NOT NULL, frame_p50 REAL, frame_p95 REAL, slow_share REAL, stalls INTEGER NOT NULL,
        first_frames INTEGER NOT NULL, first_p50 REAL, first_slow_share REAL,
        q_setting TEXT NOT NULL, q_tier INTEGER NOT NULL, q_declines INTEGER NOT NULL,
        rtt INTEGER,
        ob_step INTEGER NOT NULL, ob_state TEXT NOT NULL,
        worlds INTEGER NOT NULL, gl TEXT NOT NULL,
        tut_step INTEGER NOT NULL DEFAULT 0, -- the furthest step of the required tutorial reached (Phase 11): 0 none, 1-7, 8 done
        -- the furthest step of each making tool's guide in hand (shared/guides.ts → guideNumber): 0 none, then from 1, one past the last when the tool was used
        g_plant INTEGER NOT NULL DEFAULT 0, g_plan INTEGER NOT NULL DEFAULT 0, g_create INTEGER NOT NULL DEFAULT 0, g_game INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_play_sessions_first ON play_sessions(first_at);
      CREATE INDEX IF NOT EXISTS idx_play_sessions_player ON play_sessions(player_id, first_at);
    `);
    // A table made before Phase 11 gains the tutorial's column
    const cols = db.prepare("PRAGMA table_info(play_sessions)").all() as { name: string }[];
    if (!cols.some((c) => c.name === "tut_step")) db.exec("ALTER TABLE play_sessions ADD COLUMN tut_step INTEGER NOT NULL DEFAULT 0");
    // …and one from before the making tools' guides gains theirs
    for (const c of GUIDE_COLUMNS) if (!cols.some((x) => x.name === c)) db.exec(`ALTER TABLE play_sessions ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
  }

  /** Keep a report. `playerId` is the session's character, or null for a guest. */
  report(playerId: string | null, r: SessionReport, userAgent: string | undefined): ReportOutcome {
    const now = this.now();
    const prev = this.db.prepare("SELECT player_id, last_at, visible_ms FROM play_sessions WHERE sid = ?").get(r.sid) as
      | { player_id: string | null; last_at: number; visible_ms: number }
      | undefined;
    if (prev) {
      // A row belongs to the player it was first seen with; a guest's row may gain a player once (auth can be slow)
      if (prev.player_id && playerId && prev.player_id !== playerId) return "not_yours";
      if (now - prev.last_at < MIN_GAP_MS) return "too_soon";
    } else {
      if (now - this.windowStart >= 60_000) { this.windowStart = now; this.newInWindow = 0; }
      if (this.newInWindow >= MAX_NEW_PER_MIN) { this.refused++; return "busy"; }
      this.newInWindow++;
    }
    const { os, browser } = deviceFamily(userAgent);
    const d = r.device, ms = r.ms, f = r.frames, q = r.quality;
    const values = [
      r.build, r.visit, r.entry, r.standalone ? 1 : 0, r.automated ? 1 : 0, os, browser,
      d.touch ? 1 : 0, d.vw, d.vh, d.dpr, d.cores, d.memory,
      // Time visible only ever grows: a late, smaller report (a clock reset, a replay) doesn't shorten the session
      Math.max(ms.visible, prev?.visible_ms ?? 0),
      ms.ttfb, ms.app, ms.scene, ms.input, ms.move, ms.world,
      f.n, f.p50, f.p95, f.slow, f.stalls, f.first.n, f.first.p50, f.first.slow,
      String(q.setting), q.tier, q.declines, r.rtt, r.onboarding.step, r.onboarding.state, r.worlds, r.gl,
      r.tutorial,
      r.guides.plant, r.guides.plan, r.guides.create, r.guides.game,
    ];
    if (prev) {
      this.db.prepare(`UPDATE play_sessions SET player_id = COALESCE(player_id, ?), last_at = ?, reports = reports + 1,
        build = ?, visit = ?, entry = ?, standalone = ?, automated = ?, os = ?, browser = ?,
        touch = ?, vw = ?, vh = ?, dpr = ?, cores = ?, memory = ?, visible_ms = ?,
        t_ttfb = ?, t_app = ?, t_scene = ?, t_input = ?, t_move = ?, t_world = ?,
        frames = ?, frame_p50 = ?, frame_p95 = ?, slow_share = ?, stalls = ?, first_frames = ?, first_p50 = ?, first_slow_share = ?,
        q_setting = ?, q_tier = ?, q_declines = ?, rtt = ?, ob_step = ?, ob_state = ?, worlds = ?, gl = ?,
        tut_step = MAX(tut_step, ?),
        g_plant = MAX(g_plant, ?), g_plan = MAX(g_plan, ?), g_create = MAX(g_create, ?), g_game = MAX(g_game, ?)
        WHERE sid = ?`).run(playerId, now, ...values, r.sid);
    } else {
      this.db.prepare(`INSERT INTO play_sessions (sid, player_id, first_at, last_at, reports,
        build, visit, entry, standalone, automated, os, browser, touch, vw, vh, dpr, cores, memory, visible_ms,
        t_ttfb, t_app, t_scene, t_input, t_move, t_world,
        frames, frame_p50, frame_p95, slow_share, stalls, first_frames, first_p50, first_slow_share,
        q_setting, q_tier, q_declines, rtt, ob_step, ob_state, worlds, gl, tut_step, g_plant, g_plan, g_create, g_game)
        VALUES (?, ?, ?, ?, 1, ${values.map(() => "?").join(", ")})`).run(r.sid, playerId, now - ms.visible, now, ...values);
    }
    if (now - this.lastPrune >= PRUNE_EVERY_MS) this.prune();
    return "saved";
  }

  prune(): void {
    this.lastPrune = this.now();
    this.db.prepare("DELETE FROM play_sessions WHERE first_at < ?").run(this.now() - RETENTION_MS);
  }

  stats(): { rows: number; refused: number } {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM play_sessions").get() as { n: number };
    return { rows: Number(row.n), refused: this.refused };
  }
}
