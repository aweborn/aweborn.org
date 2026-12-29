/**
 * Ads that lead to Aweborn (Alex, 2026-12-27: Google Ad Grants, conversions counted by "the
 * click code only; no Google code on aweborn.org"). The thing counted: a visitor who came
 * from one of Aweborn's ads on Google saves a player.
 *
 * Google adds a code to an ad's link that stands for that tap (`gclid`). The page's own code
 * reads it and posts it here (src/lib/adClick.ts); nothing of Google's runs on the site.
 *
 *   POST /api/ads/click              { gclid } as text/plain JSON, from our own pages, with a session
 *   GET  /api/ads/click              { pending } for the session's own player: is a code held that would be
 *                                    reported if they saved now? The Save panel says so before they decide
 *   GET  /api/ads/conversions.csv    the file Google Ads fetches on a schedule (Basic auth,
 *                                    password $GOOGLE_ADS_CONVERSIONS_TOKEN; 404 while that is unset)
 *
 * Kept: one row per player, in a table of its own: the code, when they arrived, their player
 * id, and (once it happens) when the player was saved. Not in the session record and not in
 * the insights copy (insights-db.ts copies named tables only, and this is not one of them).
 *
 * Not kept at all: a code from a browser that sends Global Privacy Control, a code for a
 * player that is already saved (nothing would ever be reported for it), anything that does
 * not look like a click code.
 *
 * "Saved" is read from the sign-in tables, once a minute (`sweep`), so every way of saving
 * counts without a hook in each: the account whose own player this is has become a real one.
 * An anonymous visitor who signs in to a player they already had has not saved a new player,
 * and is not counted: their character joins that account, whose own player is another id.
 *
 * Leaves Aweborn: the code, the fixed name of the conversion and the time of saving. The file
 * has no other column. No name, e-mail, player id or play.
 *
 * Deleted: 90 days after the tap (Google's scheduled import re-reads 90 days on every run);
 * after 30 days if no player was saved; at once when the player is deleted (erase-player.ts).
 * The Privacy page, "Ads that lead to Aweborn", says all of this. Change them together.
 */
import type { SqlDb } from "./build-requests.js";

const DAY_MS = 24 * 3600_000;
/** A tap counts if the player is saved within this long of it. */
export const SAVE_WINDOW_MS = 30 * DAY_MS;
/** A code is held no longer than this, saved player or not. */
export const KEEP_MS = 90 * DAY_MS;
/** New codes accepted per minute, all visitors together. A flood can't grow the table without bound. */
export const MAX_NEW_PER_MIN = 600;
/**
 * The conversion action's name in the Google Ads account. It must be spelled there exactly
 * like this (docs/research/2026-12-ad-grants-click-code → "What Alex does in Google Ads").
 */
export const CONVERSION_NAME = "Saved player";

/** Google's click identifier: letters, digits, `_` and `-`. Case matters; it is kept as it came. */
const CODE = /^[A-Za-z0-9_-]{10,200}$/;

export type KeepOutcome = "kept" | "not_a_code" | "opted_out" | "already_saved" | "busy";

export interface Arrival {
  /** The session's player, or null when there is none (then there is nobody to count). */
  playerId: string | null;
  /** The session belongs to a saved player already. */
  saved: boolean;
  /** The browser sent `Sec-GPC: 1`. */
  gpc: boolean;
}

/** `2026-12-27 22:11:05`, in UTC: one of the forms Google's import template accepts, with the TimeZone row. */
function conversionTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

function has(db: SqlDb, table: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;
}

export class AdClicks {
  private windowStart = 0;
  private newInWindow = 0;

  constructor(private readonly db: SqlDb, private readonly now: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ad_clicks (
        player_id TEXT PRIMARY KEY,     -- the character that arrived; one code per player, the latest tap
        code TEXT NOT NULL,             -- Google's click identifier, as it came
        clicked_at INTEGER NOT NULL,    -- server time of the arrival
        saved_at INTEGER                -- when the player was seen saved; NULL = nothing to report
      );
      CREATE INDEX IF NOT EXISTS idx_ad_clicks_clicked ON ad_clicks(clicked_at);
    `);
  }

  /** An arrival from an ad. Keeps the code, or says why not. */
  keep(code: unknown, who: Arrival): KeepOutcome {
    if (typeof code !== "string" || !CODE.test(code)) return "not_a_code";
    if (who.gpc) return "opted_out";
    if (!who.playerId || who.saved) return "already_saved";
    const now = this.now();
    const prev = this.db.prepare("SELECT saved_at FROM ad_clicks WHERE player_id = ?").get(who.playerId) as { saved_at: number | null } | undefined;
    // A tap that already led to a saved player stays as it is: it may be in Google's hands
    if (prev && prev.saved_at !== null) return "already_saved";
    if (!prev) {
      if (now - this.windowStart >= 60_000) { this.windowStart = now; this.newInWindow = 0; }
      if (this.newInWindow >= MAX_NEW_PER_MIN) return "busy";
      this.newInWindow++;
    }
    this.db.prepare(`INSERT INTO ad_clicks (player_id, code, clicked_at) VALUES (?, ?, ?)
      ON CONFLICT(player_id) DO UPDATE SET code = excluded.code, clicked_at = excluded.clicked_at`).run(who.playerId, code, now);
    return "kept";
  }

  /** A code is held for this player that would be reported if they saved now. */
  pending(playerId: string | null): boolean {
    if (!playerId) return false;
    return this.db.prepare("SELECT 1 FROM ad_clicks WHERE player_id = ? AND saved_at IS NULL AND clicked_at >= ?").get(playerId, this.now() - SAVE_WINDOW_MS) !== undefined;
  }

  /**
   * Notice the players that were saved since the last look, then delete what is past its time.
   * Returns how many were newly seen saved.
   */
  sweep(): number {
    const now = this.now();
    let saved = 0;
    if (has(this.db, "user")) {
      const r = this.db.prepare(`UPDATE ad_clicks SET saved_at = ? WHERE saved_at IS NULL AND clicked_at >= ?
        AND player_id IN (SELECT playerId FROM user WHERE playerId IS NOT NULL AND COALESCE(isAnonymous, 0) = 0)`).run(now, now - SAVE_WINDOW_MS) as { changes?: number | bigint } | undefined;
      saved = Number(r?.changes ?? 0);
    }
    this.db.prepare("DELETE FROM ad_clicks WHERE clicked_at < ? OR (saved_at IS NULL AND clicked_at < ?)").run(now - KEEP_MS, now - SAVE_WINDOW_MS);
    return saved;
  }

  /**
   * The file Google Ads imports: one line per tap that led to a saved player. Three columns
   * and no more. Google skips a line it has already imported, so the whole list is served
   * every time, for as long as each code is held.
   */
  csv(): string {
    this.sweep();
    const rows = this.db.prepare("SELECT code, saved_at FROM ad_clicks WHERE saved_at IS NOT NULL ORDER BY saved_at, code").all() as Array<{ code: string; saved_at: number }>;
    return [
      "Parameters:TimeZone=+0000",
      "Google Click ID,Conversion Name,Conversion Time",
      ...rows.map((r) => `${r.code},${CONVERSION_NAME},${conversionTime(r.saved_at)}`),
    ].join("\n") + "\n";
  }

  /** Counts only, for the server's own log. */
  stats(): { held: number; saved: number } {
    const row = this.db.prepare("SELECT COUNT(*) AS held, COUNT(saved_at) AS saved FROM ad_clicks").get() as { held: number; saved: number };
    return { held: Number(row.held), saved: Number(row.saved) };
  }
}
