/**
 * 18+ files: this service's own list of them, and the passes that open them
 * (Phase 07, the 18+ build for files: the tag, the refusal, gated delivery; 2026-12-23).
 *
 * Words live inside a world's own document, which the door and the adult gate already
 * guard. A picture or a sound is a file with an address, so it needs three things of its own:
 *
 *   1. **The list.** A file made as 18+ (creations.ts: the rater called the ask adult, in an
 *      18+ world, for a player the adult gate allows) is recorded here once its output check
 *      has passed. genai-service keeps the file private (its `library.private`); this list is
 *      what lets this service answer without asking it: the world authority refuses such a
 *      file anywhere but an 18+ world that holds adult content (world-authority.ts), and the
 *      public route never serves it (creations.ts → handleAssets). Only ever added to.
 *
 *   2. **The pass.** A player the adult gate allows asks for a pass (GET /api/player/adult-pass)
 *      and puts it on each 18+ file's address (`/assets/adult/<file>?p=<pass>`). A pass is a
 *      random token kept here in memory with the account it was given to: nothing about the
 *      player is in the address. It lasts a few minutes, and every request with it asks the
 *      gate again, so turning the switch off shuts the files at once (index.ts also takes the
 *      account's passes away). One pass covers every 18+ file, so a world full of pictures
 *      costs one request for it, not one per picture.
 *
 *   3. **No copies.** Files served with a pass carry "private, no-store"; the app's service
 *      worker and its phone-to-phone file sharing both leave this address alone.
 *
 * Passes live in this process's memory: a restart ends them and the app asks again. That is
 * right for one sync server; more than one would need them shared.
 */
import { randomBytes } from "node:crypto";
import { getDb } from "./persistence.js";

/** The names an 18+ file can have: pictures and sounds (models come with the GPU stage). */
export const ADULT_FILE_RE = /^[a-f0-9]{64}\.(webp|mp3|wav)$/;

const known = new Set<string>();
/** Files asked about and found not to be 18+ (asked on every placement and every public file request). */
const notAdult = new Set<string>();
let tableReady = false;

function db() {
  try {
    const d = getDb();
    if (!tableReady) {
      d.exec("CREATE TABLE IF NOT EXISTS adult_file (file TEXT PRIMARY KEY, at INTEGER NOT NULL)");
      tableReady = true;
    }
    return d;
  } catch {
    return null; // no database (unit tests): memory only
  }
}

/** Record a file as 18+. Returns true the first time. */
export function markAdultFile(file: string, now = Date.now()): boolean {
  if (!ADULT_FILE_RE.test(file)) return false;
  notAdult.delete(file);
  if (known.has(file)) return false;
  known.add(file);
  const r = db()?.prepare("INSERT OR IGNORE INTO adult_file (file, at) VALUES (?, ?)").run(file, now);
  return r ? Number(r.changes) > 0 : true;
}

/** Is this an 18+ file? Anything that isn't a file name is not. */
export function isAdultFile(file: unknown): file is string {
  if (typeof file !== "string" || !ADULT_FILE_RE.test(file)) return false;
  if (known.has(file)) return true;
  if (notAdult.has(file)) return false;
  const row = db()?.prepare("SELECT 1 FROM adult_file WHERE file = ?").get(file);
  if (row) {
    known.add(file);
    return true;
  }
  if (notAdult.size > 20_000) notAdult.clear();
  notAdult.add(file);
  return false;
}

/** Tests only. */
export function resetAdultFilesForTests(): void {
  known.clear();
  notAdult.clear();
  tableReady = false;
}

/** How long a pass opens 18+ files. The app asks for a new one before this runs out. */
export const ADULT_PASS_TTL_MS = 5 * 60_000;

export class AdultPasses {
  private passes = new Map<string, { accountId: string; exp: number }>();
  constructor(private readonly ttlMs = ADULT_PASS_TTL_MS, private readonly max = 50_000) {}

  /** A new pass for this account. The caller has already asked the adult gate. */
  issue(accountId: string, now = Date.now()): { pass: string; expiresAt: number } {
    if (this.passes.size >= this.max) this.sweep(now);
    // Still full of live passes (a flood): the oldest go first, so nobody new is locked out
    while (this.passes.size >= this.max) this.passes.delete(this.passes.keys().next().value!);
    const pass = randomBytes(24).toString("base64url");
    const exp = now + this.ttlMs;
    this.passes.set(pass, { accountId, exp });
    return { pass, expiresAt: exp };
  }

  /** The account a live pass was given to, or null (unknown, run out, malformed). */
  accountOf(pass: unknown, now = Date.now()): string | null {
    if (typeof pass !== "string" || pass.length < 16 || pass.length > 64) return null;
    const p = this.passes.get(pass);
    if (!p) return null;
    if (p.exp <= now) {
      this.passes.delete(pass);
      return null;
    }
    return p.accountId;
  }

  /** Take every pass this account holds (the switch went off, or the account was deleted). Returns how many. */
  revoke(accountId: string): number {
    let n = 0;
    for (const [pass, p] of this.passes) {
      if (p.accountId !== accountId) continue;
      this.passes.delete(pass);
      n++;
    }
    return n;
  }

  private sweep(now: number): void {
    for (const [pass, p] of this.passes) if (p.exp <= now) this.passes.delete(pass);
  }

  get size(): number {
    return this.passes.size;
  }
}
