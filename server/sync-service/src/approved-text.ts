/**
 * Texts the server has checked and may appear on a placed object (2026-11-10).
 *
 * A sign's `text` is written into the world doc by the client, so before this
 * a client could put any words there, skipping the lore check. Now the lore
 * endpoint records every text that passed its output check, and the world
 * authority reverts a new or changed `text` it never approved. Texts already
 * in a world when it loads are grandfathered (in memory), so old signs can
 * still be moved and duplicated.
 *
 * A text approved by the rater as "adult" (18+ step 2: the tag on creations) may only
 * appear in an 18+ world: `isApprovedText(text, false)` says no to it. The tag is only
 * ever added: once a text is adult it stays adult, even if it later passes for everyone.
 *
 * Keyed by sha256 of the exact text. Kept in SQLite so a sign placed offline
 * and synced later still matches; works in memory only when there's no DB (tests).
 */
import { createHash } from "node:crypto";
import { getDb } from "./persistence.js";

type Tier = "everyone" | "adult";
const mem = new Map<string, Tier>();
let tableReady = false;

const key = (text: string) => createHash("sha256").update(text).digest("hex");

function db() {
  try {
    const d = getDb();
    if (!tableReady) {
      d.exec("CREATE TABLE IF NOT EXISTS approved_text (sha TEXT PRIMARY KEY, at INTEGER NOT NULL)");
      // 2026-12-23: 'adult' for texts the rater passed as 18+; NULL means everyone
      if (!(d.prepare("PRAGMA table_info(approved_text)").all() as { name: string }[]).some((c) => c.name === "tier")) d.exec("ALTER TABLE approved_text ADD COLUMN tier TEXT");
      tableReady = true;
    }
    return d;
  } catch {
    return null; // no database (unit tests): memory only
  }
}

/** Record a text that passed the safety check. `persist: false` = grandfathered, memory only. `adult` = passed as 18+ only. */
export function approveText(text: string, opts: { persist?: boolean; adult?: boolean } = {}): void {
  const k = key(text);
  const was = tierOf(k);
  if (opts.persist === false) {
    // Grandfathered: never changes what a check already decided about the same words
    if (was === null) mem.set(k, opts.adult ? "adult" : "everyone");
    return;
  }
  const tier: Tier = opts.adult || was === "adult" ? "adult" : "everyone"; // only ever raised
  mem.set(k, tier);
  const d = db();
  d?.prepare("INSERT OR IGNORE INTO approved_text (sha, at) VALUES (?, ?)").run(k, Date.now());
  if (tier === "adult") d?.prepare("UPDATE approved_text SET tier = 'adult' WHERE sha = ?").run(k);
}

function tierOf(k: string): Tier | null {
  const m = mem.get(k);
  if (m === "adult") return m;
  // An everyone entry in memory may have been raised by another path since: the table decides
  const row = db()?.prepare("SELECT tier FROM approved_text WHERE sha = ?").get(k) as { tier: string | null } | undefined;
  if (!row) return m ?? null;
  const tier: Tier = row.tier === "adult" ? "adult" : "everyone";
  mem.set(k, tier);
  return tier;
}

/** May this text appear on an object? In a world for everyone, a text approved as 18+ may not. */
export function isApprovedText(text: string, adultWorld = false): boolean {
  const tier = tierOf(key(text));
  return tier === "everyone" || (tier === "adult" && adultWorld);
}

/** Tests only. */
export function resetApprovedTextForTests(): void {
  mem.clear();
}
