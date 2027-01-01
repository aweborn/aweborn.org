/**
 * Progress: awe = the character's experience (Rough Draft M3, 2026-10-27).
 *
 * One row per character (XP, skill uses, explorer stats, the highest chapter
 * reached) plus an append-only `xp_event` log. Every grant has a kind and,
 * where it can repeat, a ref, so retries never double-count: (character,
 * kind, ref) is unique.
 *
 * Sources: server-observed (entering a world, first visits, reactions,
 * settled creations, planting a world) and client-reported (piloting and
 * building skills, flight distance), the same cheap-check trust level as
 * World Index sightings until Phase 09 derives them on the server.
 *
 * Awe never touches the ledger or the high-water line (Alex, 2026-10-27).
 *
 * Phase 11 (Q5, Alex 2026-12-27: "existing players can be moved to the tutorial village
 * and reset to the beginning"): the first boot with this code copies every row to
 * `progress_before_village` and starts everyone's ladder at chapter 1. Awe, skill counts,
 * visits, sightings and distance are not touched. `restoreBeforeVillage()` puts the
 * chapters back.
 */

import type Database from "better-sqlite3";
import { ORIGIN_WORLD_ID, type PlayerProgress } from "../../../shared/crdt-schema.js";
import {
  REQUIRED_CHAPTERS,
  REQUIRED_SKILLS,
  SKILLS,
  TAUGHT_TOOLS,
  VOYAGER_CHAPTER,
  XP,
  chapterFor,
  creationXp,
  emptyStats,
  levelFor,
  masteredCount,
  masteryUses,
  progressView,
  type ProgressStats,
  type ProgressView,
  type Skill,
  type Tool,
} from "../../../shared/progress.js";

/** Fastest flight is 80 u/s; allow a little slack per report. */
const MAX_FLIGHT_SPEED = 100;
const FLIGHT_SLACK = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Row {
  character_id: string;
  xp: number;
  stats: string;
  chapter: number;
  floor: number;
  level_at_warp: number | null;
  flight_at: number | null;
}

/** What changed, for the client's toasts. */
export interface ProgressDelta {
  xp: number;
  level?: number;
  chapter?: number;
}

export class Progress {
  constructor(
    private db: Database.Database,
    /** Worlds inside the Frontier now (explorer thresholds shrink with a sparse universe). */
    private worldsInFrontier: () => number = () => 10,
    private now: () => number = Date.now,
    /**
     * The other characters of the same saved player. Signing in to a player who has done the
     * required set restores the unlocks (Q2), and a device that signs in keeps playing its own
     * character, so the required set is one thing for the whole player, not per character.
     */
    private siblings: (characterId: string) => string[] = () => [],
  ) {
    const fresh = !this.hasTable("progress");
    // The copy's table is made with the first boot of the village's ladder: no table yet = not yet done
    const copied = this.hasTable("progress_before_village");
    db.exec(`
      CREATE TABLE IF NOT EXISTS progress (
        character_id  TEXT PRIMARY KEY,
        xp            INTEGER NOT NULL DEFAULT 0,
        stats         TEXT    NOT NULL,
        chapter       INTEGER NOT NULL DEFAULT 1,
        floor         INTEGER NOT NULL DEFAULT 1,
        -- When chapter 7 was reached, and the level then. Chapter 7 was "Warp" until
        -- 2026-12-31 and is "Voyager" now; the columns keep their names (no migration).
        warp_at       INTEGER,
        level_at_warp INTEGER,
        flight_at     INTEGER,
        updated_at    INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS xp_event (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT    NOT NULL,
        kind         TEXT    NOT NULL,
        amount       INTEGER NOT NULL,
        ref          TEXT,
        at           INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS progress_before_village (
        character_id  TEXT PRIMARY KEY,
        xp            INTEGER NOT NULL,
        stats         TEXT    NOT NULL,
        chapter       INTEGER NOT NULL,
        floor         INTEGER NOT NULL,
        warp_at       INTEGER,
        level_at_warp INTEGER,
        flight_at     INTEGER,
        updated_at    INTEGER NOT NULL,
        saved_at      INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS xp_event_ref ON xp_event(character_id, kind, ref) WHERE ref IS NOT NULL;
      CREATE INDEX IF NOT EXISTS xp_event_char_at ON xp_event(character_id, at);
    `);
    if (!fresh && !copied) this.startEveryoneAtTheBeginning();
    this.keepOpenWhatWasOpen();
  }

  /**
   * The teachers came after the locks (slice 4 after slice 2): a character that was past the
   * required set before any teacher stood in Firstlight had Create, Plan, Plant a world and Games
   * open, and a lock that came later must not close a tool on someone who had it. Such a row is
   * told apart by its stats having no `taught` at all: every row written since has one, and a row
   * only gets past the required set by being written. So this changes nothing on a later boot.
   */
  private keepOpenWhatWasOpen(): void {
    const all = JSON.stringify(Object.fromEntries(TAUGHT_TOOLS.map((t) => [t, true])));
    this.db
      .prepare(
        `UPDATE progress SET stats = json_set(stats, '$.taught', json(?))
         WHERE chapter > ? AND json_valid(stats) AND json_type(stats, '$.taught') IS NULL`,
      )
      .run(all, REQUIRED_CHAPTERS);
  }

  private hasTable(name: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name);
  }

  /**
   * Once (Q5): keep each character's row as it was, then start the ladder at chapter 1.
   * Only `chapter` and `floor` change. The ladder's steps tick from `stats.learned`, which
   * no row has yet, so every step starts undone while the counts behind level and mastery stay.
   */
  private startEveryoneAtTheBeginning(): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO progress_before_village (character_id, xp, stats, chapter, floor, warp_at, level_at_warp, flight_at, updated_at, saved_at)
           SELECT character_id, xp, stats, chapter, floor, warp_at, level_at_warp, flight_at, updated_at, ? FROM progress`,
        )
        .run(this.now());
      this.db.prepare(`UPDATE progress SET chapter = 1, floor = 1`).run();
    })();
  }

  /**
   * Undo the above: every character gets back at least the chapter it had (a chapter
   * earned since is kept if higher). Returns how many rows changed. Nothing calls this
   * on its own; `POST /api/admin/progress/restore-before-village` does, with the admin token.
   */
  restoreBeforeVillage(): number {
    return this.db
      .prepare(
        `UPDATE progress SET
           chapter = MAX(chapter, (SELECT b.chapter FROM progress_before_village b WHERE b.character_id = progress.character_id)),
           floor   = MAX(floor,   (SELECT b.floor   FROM progress_before_village b WHERE b.character_id = progress.character_id))
         WHERE character_id IN (SELECT character_id FROM progress_before_village)
           AND (chapter < (SELECT b.chapter FROM progress_before_village b WHERE b.character_id = progress.character_id)
             OR floor   < (SELECT b.floor   FROM progress_before_village b WHERE b.character_id = progress.character_id))`,
      )
      .run().changes;
  }

  // ── Reading ──────────────────────────────────────────────────────

  view(characterId: string): ProgressView & { levelsSinceVoyager: number } {
    this.inheritRequired(characterId);
    this.inheritTaught(characterId);
    const r = this.load(characterId);
    const stats = parseStats(r.stats);
    const v = { ...progressView(r.xp, stats, r.chapter, this.worldsInFrontier()), newcomer: this.newcomer(characterId, stats) };
    return { ...v, levelsSinceVoyager: r.level_at_warp === null ? 0 : Math.max(0, v.level - r.level_at_warp) };
  }

  /**
   * Has this character been inside no world but Origin? The pointer to a newcomer's first world
   * hangs on it. Origin counts as a visit like any world (Alex, 2026-12-31), and everyone who
   * starts in Firstlight has that one visit before they have seen any other world.
   */
  private newcomer(characterId: string, stats: ProgressStats): boolean {
    if (stats.visits === 0) return true;
    if (stats.visits > 1) return false;
    const other = this.db
      .prepare(`SELECT 1 FROM xp_event WHERE character_id = ? AND kind = 'visit' AND ref IS NOT ? LIMIT 1`)
      .get(characterId, ORIGIN_WORLD_ID);
    return !other;
  }

  /**
   * A character whose player has already done the required set on another character has done it
   * too: the same as "I've played before", for no awe. Only the required set travels; the maker
   * tools and the leash stay each character's own, as they were.
   */
  private inheritRequired(characterId: string): void {
    if (this.load(characterId).chapter > REQUIRED_CHAPTERS) return;
    const others = this.siblings(characterId);
    if (others.length === 0) return;
    const done = this.db
      .prepare(`SELECT 1 FROM progress WHERE chapter > ? AND character_id IN (${others.map(() => "?").join(",")}) LIMIT 1`)
      .get(REQUIRED_CHAPTERS, ...others);
    if (done) this.requiredLearned(characterId);
  }

  /**
   * What a teacher showed one of a player's characters, every one of them has been shown: a tool
   * is the player's to know, not the character's. Only once this character's own required set is
   * done (which `inheritRequired` has just seen to).
   */
  private inheritTaught(characterId: string): void {
    const r = this.load(characterId);
    if (r.chapter <= REQUIRED_CHAPTERS) return;
    const mine = parseStats(r.stats).taught;
    if (TAUGHT_TOOLS.every((t) => mine[t])) return;
    const others = this.siblings(characterId);
    if (others.length === 0) return;
    const rows = this.db
      .prepare(`SELECT stats FROM progress WHERE character_id IN (${others.map(() => "?").join(",")})`)
      .all(...others) as Array<{ stats: string }>;
    const more = TAUGHT_TOOLS.filter((t) => !mine[t] && rows.some((o) => parseStats(o.stats).taught[t]));
    if (more.length === 0) return;
    this.mutate(characterId, (_r, stats) => { for (const t of more) stats.taught[t] = true; return 0; }, false);
  }

  /** What admission needs (`baseCap`). */
  playerProgress(characterId: string): PlayerProgress {
    const v = this.view(characterId);
    return { chapter: v.chapter, voyager: v.voyager, levelsSinceVoyager: v.levelsSinceVoyager };
  }

  // ── Events ───────────────────────────────────────────────────────

  /** A skill used successfully `n` times (client-reported ones are capped by the caller). */
  useSkill(characterId: string, skill: Skill, n = 1): ProgressDelta {
    return this.mutate(characterId, (r, stats) => {
      const before = stats.skills[skill] ?? 0;
      const after = before + Math.max(1, Math.floor(n));
      stats.skills[skill] = after;
      stats.learned[skill] = true;
      let xp = 0;
      if (before === 0) xp += this.grant(r, "skill", XP.skillFirst, skill);
      const m = masteryUses(skill);
      if (before < m && after >= m) xp += this.grant(r, "mastery", XP.skillMastered, skill);
      return xp;
    });
  }

  /**
   * "I've played before" (Q2): the required set counts as learned, at once, and the four making
   * tools count as shown (Alex, 2026-12-29): someone who has played before has used them, and
   * should not have to visit four teachers to get them back. No awe is given for it: nothing
   * was done, and the chapters passed this way pay nothing either.
   */
  playedBefore(characterId: string): ProgressDelta {
    return this.mutate(
      characterId,
      (_r, stats) => {
        for (const s of REQUIRED_SKILLS) stats.learned[s] = true;
        for (const t of TAUGHT_TOOLS) stats.taught[t] = true;
        return 0;
      },
      false,
    );
  }

  /**
   * The required set counts as learned and nothing else: what one of a player's characters
   * walked, the others have walked (`inheritRequired`). What the teachers showed travels by
   * itself (`inheritTaught`), so a tool nobody was shown stays with its teacher.
   */
  private requiredLearned(characterId: string): ProgressDelta {
    return this.mutate(
      characterId,
      (_r, stats) => {
        for (const s of REQUIRED_SKILLS) stats.learned[s] = true;
        return 0;
      },
      false,
    );
  }

  /** First sighting of a world by this character's account. */
  sighted(characterId: string, worldId: string): ProgressDelta {
    return this.mutate(characterId, (r, stats) => {
      const xp = this.grant(r, "sighting", XP.sighting, worldId);
      if (xp > 0) stats.sightings += 1;
      return xp;
    });
  }

  /** First visit (server-observed): shared awe doubles it. */
  firstVisit(characterId: string, worldId: string, companions: number): ProgressDelta {
    return this.mutate(characterId, (r, stats) => {
      const xp = this.grant(r, "visit", XP.firstVisit * (companions > 0 ? 2 : 1), worldId);
      if (xp > 0) stats.visits += 1;
      return xp;
    });
  }

  /**
   * A teacher in Firstlight showed a tool (Phase 11, slice 4, Q12): the tool is open from now on.
   * Only once the required set is done (the teachers say so before that), and for no awe: being
   * shown is not doing. Null when it changed nothing (not a taught tool, or not yet).
   */
  teach(characterId: string, tool: Tool): ProgressDelta | null {
    if (!TAUGHT_TOOLS.includes(tool)) return null;
    if (this.load(characterId).chapter <= REQUIRED_CHAPTERS) return null;
    return this.mutate(characterId, (_r, stats) => { stats.taught[tool] = true; return 0; }, false);
  }

  /** Someone else's first visit to a world you made: the main XP source for makers. */
  reaction(creatorId: string, worldId: string, visitorAccountId: string): ProgressDelta {
    return this.mutate(creatorId, (r) => this.grant(r, "reaction", XP.reaction, `${worldId}:${visitorAccountId}`));
  }

  /** A creation settled: concave XP, capped per rolling day, plus the skill use. */
  creation(characterId: string, mana: number, ref: string, skill: Skill = "mesh"): ProgressDelta {
    const d = this.useSkill(characterId, skill);
    const more = this.mutate(characterId, (r) => {
      const today = (this.db
        .prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM xp_event WHERE character_id = ? AND kind = 'creation' AND at >= ?`)
        .get(characterId, this.now() - DAY_MS) as { s: number }).s;
      const amount = Math.min(creationXp(mana), Math.max(0, XP.creationDailyMax - today));
      return amount > 0 ? this.grant(r, "creation", amount, ref) : 0;
    });
    return merge(d, more);
  }

  /**
   * A match finished (Phase 10, Q11: awe for finishing, never for winning). Granted once
   * per match (`matchId` is the ref) and capped per rolling day, so matches can't be farmed.
   */
  match(characterId: string, amount: number, matchId: string, dailyMax: number): ProgressDelta {
    return this.mutate(characterId, (r) => {
      const today = (this.db
        .prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM xp_event WHERE character_id = ? AND kind = 'match' AND at >= ?`)
        .get(characterId, this.now() - DAY_MS) as { s: number }).s;
      const give = Math.min(Math.floor(amount), Math.max(0, dailyMax - today));
      return give > 0 ? this.grant(r, "match", give, matchId) : 0;
    });
  }

  /**
   * Flight since the last report (client-reported, teleports excluded).
   * Cheap check: never more than max speed × elapsed time.
   */
  flight(characterId: string, distance: number, farthest: number): ProgressDelta {
    return this.mutate(characterId, (r, stats) => {
      const now = this.now();
      const elapsed = r.flight_at === null ? 60_000 : Math.min(10 * 60_000, now - r.flight_at);
      r.flight_at = now;
      const d = clampNum(distance, 0, (MAX_FLIGHT_SPEED * elapsed) / 1000 + FLIGHT_SLACK);
      const steps0 = Math.floor(stats.distance / XP.distanceStep);
      stats.distance += d;
      stats.farthest = Math.max(stats.farthest, clampNum(farthest, 0, 1e7));
      let xp = 0;
      for (let s = steps0 + 1; s <= Math.floor(stats.distance / XP.distanceStep); s++) xp += this.grant(r, "distance", XP.distance, String(s));
      return xp;
    });
  }

  // ── Internals ────────────────────────────────────────────────────

  private load(characterId: string): Row {
    const r = this.db.prepare(`SELECT * FROM progress WHERE character_id = ?`).get(characterId) as Row | undefined;
    if (r) return r;
    const row: Row = { character_id: characterId, xp: 0, stats: JSON.stringify(emptyStats()), chapter: 1, floor: 1, level_at_warp: null, flight_at: null };
    this.db
      .prepare(`INSERT OR IGNORE INTO progress (character_id, stats, chapter, floor, updated_at) VALUES (?, ?, 1, 1, ?)`)
      .run(characterId, row.stats, this.now());
    return row;
  }

  /** Load → change → recompute chapter (never drops) → save, in one transaction. */
  private mutate(characterId: string, fn: (r: Row, stats: ProgressStats) => number, award = true): ProgressDelta {
    return this.db.transaction((): ProgressDelta => {
      const r = this.load(characterId);
      const stats = parseStats(r.stats);
      const levelBefore = levelFor(r.xp, masteredCount(stats));
      const chapterBefore = r.chapter;
      let xp = fn(r, stats);

      const computed = chapterFor(stats, this.worldsInFrontier(), Math.max(r.floor, r.chapter));
      if (award) for (let n = r.chapter + 1; n <= computed; n++) xp += this.grant(r, "chapter", XP.chapter, String(n));
      r.chapter = Math.max(r.chapter, computed);
      const level = levelFor(r.xp, masteredCount(stats));
      let voyagerAt: number | null = null;
      if (chapterBefore < VOYAGER_CHAPTER && r.chapter >= VOYAGER_CHAPTER) {
        voyagerAt = this.now();
        // Kept from the first time chapter 7 was reached: a ladder walked again must not cost the levels earned since
        r.level_at_warp ??= level;
      }
      this.db
        .prepare(
          `UPDATE progress SET xp = ?, stats = ?, chapter = ?, level_at_warp = ?, flight_at = ?, updated_at = ?,
                  warp_at = COALESCE(warp_at, ?) WHERE character_id = ?`,
        )
        .run(r.xp, JSON.stringify(stats), r.chapter, r.level_at_warp, r.flight_at, this.now(), voyagerAt, characterId);
      const delta: ProgressDelta = { xp };
      if (level > levelBefore) delta.level = level;
      if (r.chapter > chapterBefore) delta.chapter = r.chapter;
      return delta;
    })();
  }

  /** Append an XP event (deduped on ref) and add it to the row. Returns what was granted. */
  private grant(r: Row, kind: string, amount: number, ref?: string): number {
    if (!(amount > 0)) return 0;
    const res = this.db
      .prepare(`INSERT OR IGNORE INTO xp_event (character_id, kind, amount, ref, at) VALUES (?, ?, ?, ?, ?)`)
      .run(r.character_id, kind, Math.round(amount), ref ?? null, this.now());
    if (res.changes === 0) return 0;
    r.xp += Math.round(amount);
    return Math.round(amount);
  }
}

function parseStats(s: string): ProgressStats {
  try {
    const v = JSON.parse(s) as Partial<ProgressStats>;
    const skills: ProgressStats["skills"] = {};
    for (const k of SKILLS) {
      const n = v.skills?.[k];
      if (typeof n === "number" && n > 0) skills[k] = n;
    }
    const learned: ProgressStats["learned"] = {};
    for (const k of SKILLS) if (v.learned?.[k] === true) learned[k] = true;
    const taught: ProgressStats["taught"] = {};
    for (const k of TAUGHT_TOOLS) if (v.taught?.[k] === true) taught[k] = true;
    return {
      skills,
      learned,
      taught,
      visits: num(v.visits),
      sightings: num(v.sightings),
      distance: num(v.distance),
      farthest: num(v.farthest),
    };
  } catch {
    return emptyStats();
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const clampNum = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, num(v)));

function merge(a: ProgressDelta, b: ProgressDelta): ProgressDelta {
  const out: ProgressDelta = { xp: a.xp + b.xp };
  const level = Math.max(a.level ?? 0, b.level ?? 0);
  const chapter = Math.max(a.chapter ?? 0, b.chapter ?? 0);
  if (level) out.level = level;
  if (chapter) out.chapter = chapter;
  return out;
}
