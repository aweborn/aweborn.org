/**
 * Taking part in research: a player's own yes, apart from the 18+ door.
 *
 * Alex, 2026-12-31: "If research thinks it needs to be a separate 'take part in
 * research' toggle, then that makes sense. We need to tune it the way academia will
 * expect it so we can publish. Please do that, but it can only be open for people 18+
 * because we only want to research on adults." This replaces Phase 10 Q10b
 * (2026-11-23), where the 18+ door made a research candidate.
 *
 *   - Off until the player turns it on, after reading the consent text
 *     (shared/research-consent.ts) and stating that they are 18 or older. Nobody is
 *     asked their age: the statement is theirs, as at the 18+ door.
 *   - It does not need the 18+ door, and the door no longer has anything to do with
 *     research.
 *   - **It covers play from the moment it is turned on.** `covers(account, at)` is the
 *     question research asks. Turning it off takes everything out; turning it on again
 *     starts afresh, so what was withdrawn stays withdrawn.
 *   - Players who were candidates through the door are not carried over: their matches
 *     from before are older than any yes they can give here.
 *
 * Stored, per account: whether it is on, when that last changed, and which version of
 * the text was agreed to. A "no" is stored too, so a player is asked once and not
 * again. Pure SQL over the minimal db interface (tests run on node:sqlite).
 */
import { RESEARCH_CONSENT_VERSION } from "../../../shared/research-consent.js";
import type { SqlDb } from "./build-requests.js";

/**
 * Until this moment the 18+ door made a research candidate (Q10b). A player whose door
 * has been on since before it was told, at that switch, that their play was studied;
 * they are asked the new question once (index.ts → /api/player/me `research.ask`).
 * `DOOR_MADE_CANDIDATES_UNTIL` in the environment moves it, for the rig's walkthrough only.
 */
export const DOOR_MADE_CANDIDATES_UNTIL = Number(process.env.DOOR_MADE_CANDIDATES_UNTIL) || Date.UTC(2026, 11, 31, 20, 0, 0);

export type ConsentRefusal = "adult_required" | "old_version";

export class ResearchConsent {
  constructor(private readonly db: SqlDb) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS research_consent (
        account_id TEXT PRIMARY KEY,
        joined INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        version TEXT NOT NULL
      );
    `);
  }

  private row(accountId: string | null | undefined): { joined: number; changed_at: number; version: string } | undefined {
    if (!accountId) return undefined;
    return this.db.prepare("SELECT joined, changed_at, version FROM research_consent WHERE account_id = ?").get(accountId) as { joined: number; changed_at: number; version: string } | undefined;
  }

  /** Has this account said yes, and not taken it back? */
  joined(accountId: string | null | undefined): boolean {
    return Boolean(this.row(accountId)?.joined);
  }

  /** Has this account answered at all, yes or no? (Asked once, not again.) */
  answered(accountId: string | null | undefined): boolean {
    return this.row(accountId) !== undefined;
  }

  /** When the current yes was given, or null. */
  since(accountId: string | null | undefined): number | null {
    const r = this.row(accountId);
    return r?.joined ? r.changed_at : null;
  }

  /** May research use what this account did at time `at`? Only under the yes that stands now. */
  covers(accountId: string | null | undefined, at: number): boolean {
    const since = this.since(accountId);
    return since !== null && at >= since;
  }

  /**
   * Say yes: needs the player's statement that they are 18 or older, and the version of
   * the text they read to be the current one. Returns why not, or null when it is on.
   */
  join(accountId: string, said: { adult: unknown; version: unknown }, now = Date.now()): ConsentRefusal | null {
    if (said.adult !== true) return "adult_required";
    if (said.version !== RESEARCH_CONSENT_VERSION) return "old_version";
    if (this.joined(accountId)) return null; // already on: the first yes stands, with its date
    this.write(accountId, 1, now);
    return null;
  }

  /** Say no, or take a yes back. */
  leave(accountId: string, now = Date.now()): void {
    const r = this.row(accountId);
    if (r && !r.joined) return;
    this.write(accountId, 0, now);
  }

  private write(accountId: string, joined: 0 | 1, now: number): void {
    this.db.prepare(`
      INSERT INTO research_consent (account_id, joined, changed_at, version) VALUES (?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET joined = excluded.joined, changed_at = excluded.changed_at, version = excluded.version
    `).run(accountId, joined, now, RESEARCH_CONSENT_VERSION);
  }

  forget(accountId: string): boolean {
    return forgetResearchConsent(this.db, accountId);
  }
}

/** Erasure, for whatever deletes an account. Safe before the table exists. */
export function forgetResearchConsent(db: SqlDb, accountId: string): boolean {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'research_consent'").get()) return false;
  const had = Boolean(db.prepare("SELECT 1 FROM research_consent WHERE account_id = ?").get(accountId));
  db.prepare("DELETE FROM research_consent WHERE account_id = ?").run(accountId);
  return had;
}
