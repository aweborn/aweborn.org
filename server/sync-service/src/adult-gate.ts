/**
 * The adult gate (Phase 07 → "Settled 2026-12-23"; 18+ build, steps 1 and 5).
 *
 * The 18+ door (age-door.ts) is a toggle and decides who may enter, make and see into an
 * 18+ world. This decides the next thing: who may make and be shown **adult content**
 * there. The rule is `adultAccess()` in shared/age-check-places.ts: the door is on, and
 * the player is in a known place that takes the switch alone, or has passed an age check.
 * A place we can't work out counts as one that needs a check (fail closed).
 *
 * Two facts are kept here:
 *   1. `age_check`: an account passed an age check. Only "passed", when and by what
 *      method; never a selfie, an ID or a date of birth. Until a vendor is wired in, the
 *      one method is "operator": Aweborn confirmed the person is an adult itself (the
 *      admin route in index.ts).
 *   2. `adult_content`: an 18+ world holds adult content (set the first time something
 *      rated "adult" is approved in it, never unset). From then on the door alone no
 *      longer opens that world: entering it takes `allows`. An 18+ world with nothing
 *      adult in it stays open to everyone behind the door, as before.
 *
 * Where a player is: `placeOf(ip)`. No lookup is installed yet (step 5), so every place
 * is unknown and only accounts with a passed check are allowed. That is deliberate:
 * adult content stays off for everyone else until the lookup exists.
 *
 * Pure SQL over the minimal db interface, so tests run on node:sqlite.
 */
import type { SqlDb } from "./build-requests.js";
import { adultAccess, type AdultAccess, type Place } from "../../../shared/age-check-places.js";

export type PlaceLookup = (ip: string | null | undefined) => Place | undefined;

export class AdultGate {
  /** IP → place. Swapped in when the lookup is built; until then nowhere is known. */
  placeOf: PlaceLookup = () => undefined;

  constructor(private readonly db: SqlDb, private readonly doorOpen: (accountId: string | null | undefined) => boolean) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS age_check (
        account_id TEXT PRIMARY KEY,
        passed_at INTEGER NOT NULL,
        method TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS adult_content (
        world_id TEXT PRIMARY KEY,
        at INTEGER NOT NULL
      );
    `);
  }

  /** Has this account passed an age check? */
  passed(accountId: string | null | undefined): boolean {
    if (!accountId) return false;
    return Boolean(this.db.prepare("SELECT 1 FROM age_check WHERE account_id = ?").get(accountId));
  }

  /** Record (or take back) a passed check. `method` says how: "operator" today, a vendor's name later. */
  setPassed(accountId: string, passed: boolean, method = "operator", now = Date.now()): boolean {
    if (!passed) {
      this.db.prepare("DELETE FROM age_check WHERE account_id = ?").run(accountId);
      return false;
    }
    this.db.prepare(`
      INSERT INTO age_check (account_id, passed_at, method) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET passed_at = excluded.passed_at, method = excluded.method
    `).run(accountId, now, method.slice(0, 40));
    return true;
  }

  /** The whole answer, with the reason when it is no. */
  access(accountId: string | null | undefined, ip: string | null | undefined): AdultAccess {
    return adultAccess({ doorOpen: this.doorOpen(accountId), place: this.placeOf(ip), ageCheckPassed: this.passed(accountId) });
  }

  /** May adult content be made by, and shown to, this account from this address? */
  allows(accountId: string | null | undefined, ip: string | null | undefined): boolean {
    return this.access(accountId, ip).ok;
  }

  /** Asked on every message in an 18+ world, so the answer is kept in memory (it only ever goes from no to yes). */
  private holds = new Map<string, boolean>();

  /** Does this 18+ world hold adult content? */
  worldHolds(worldId: string): boolean {
    let h = this.holds.get(worldId);
    if (h === undefined) {
      h = Boolean(this.db.prepare("SELECT 1 FROM adult_content WHERE world_id = ?").get(worldId));
      if (this.holds.size > 5000) this.holds.clear();
      this.holds.set(worldId, h);
    }
    return h;
  }

  /** Something rated "adult" was approved in this world. Returns true the first time. */
  markWorld(worldId: string, now = Date.now()): boolean {
    if (this.worldHolds(worldId)) return false;
    this.db.prepare("INSERT OR IGNORE INTO adult_content (world_id, at) VALUES (?, ?)").run(worldId, now);
    this.holds.set(worldId, true);
    return true;
  }

  /** Erasure: forget that this account passed a check. Returns whether there was anything. */
  forget(accountId: string): boolean {
    return forgetAgeCheck(this.db, accountId);
  }
}

/** `AdultGate.forget` without a gate, for whatever deletes an account. Safe before the table exists. */
export function forgetAgeCheck(db: SqlDb, accountId: string): boolean {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'age_check'").get()) return false;
  const had = Boolean(db.prepare("SELECT 1 FROM age_check WHERE account_id = ?").get(accountId));
  db.prepare("DELETE FROM age_check WHERE account_id = ?").run(accountId);
  return had;
}

// One gate for the process, so creations.ts and minds.ts can ask without it being threaded through every call.
let gate: AdultGate | null = null;
export function setAdultGate(g: AdultGate | null): void { gate = g; }
export function adultGate(): AdultGate | null { return gate; }
