/**
 * World write authority (Rough Draft M1, 2026-10-27): who may change what in a
 * world's CRDT. Pure and shared: the sync-service enforces it on every client
 * `world-update` (reverting what breaks it), and the client uses the same rules
 * to only offer tools that will stick.
 *
 * ROADMAP "Object removal governance":
 *   1. The world's **creator** may change anything (as may **co-creators**, "builders",
 *      whom the creator or another builder names).
 *   2. A **placer** may move, edit or delete what they placed. Rights belong to the
 *      account: every character on it counts as the creator, a builder or the placer
 *      if any one of them is.
 *   3. Everyone else (guests included) may place new things as themselves and
 *      **kick** anything (event-sourced physics), nothing more.
 * Terrain, sky, physics and world meta: creator + co-creators only; `creator`
 * and `coCreators` themselves are server-written only.
 *
 * The stage (Phase 10, Q5b): when the world has a game, its arena's spot in the live
 * world belongs to the creator and co-creators alone. Nobody else places, edits,
 * kicks or removes anything there.
 */
import { inBounds, type Bounds } from "./game.js";
import { FORMER_PLAYER_ID } from "./names.js";
import { ORIGIN_WORLD_ID } from "./crdt-schema.js";

export type Rec = Record<string, unknown>;

export interface WorldActor {
  /** The acting character's playerId; null for a guest (no session). */
  readonly id: string | null;
  /** True when this actor is the world's creator or a co-creator. May be computed lazily. */
  readonly owner: boolean;
  /**
   * Every character on the actor's account (Alex, 2026-11-07: one person, one set of
   * rights). What any of them placed, all of them may edit. May be computed lazily.
   */
  readonly mine?: readonly string[];
}

/** Top-level world maps the authority guards (besides `objects` and the server-only `chat`). */
export const GUARDED_WORLD_MAPS = ["meta", "physics", "terrain"] as const;
export type GuardedWorldMap = (typeof GUARDED_WORLD_MAPS)[number];

/** Meta keys nobody but the server writes. */
export const SERVER_ONLY_META_KEYS: ReadonlySet<string> = new Set(["creator", "coCreators", "createdAt", "parentWorldId", "solidified", "game"]);

/**
 * Object keys nobody but the server writes: a creation's **mind** (NPC persona summary,
 * Phase 07 Life & minds) is compiled and safety-checked server-side, so a client may
 * neither set, change nor copy it (deleting the whole object is still fine).
 * `adult` (2026-12-23): the server's mark that the object's file is an 18+ file, which tells
 * every client to load it through the gate. The server knows which files are 18+; a client's
 * word for it would be worth nothing either way.
 */
export const SERVER_ONLY_OBJECT_KEYS: ReadonlySet<string> = new Set(["mind", "gameProp", "adult"]);

/**
 * Media objects (a picture, a sounding orb, a lore sign) keep what they were made from:
 * once placed, nobody rewrites their words, file or kind (Alex, 2026-11-02: whoever picks
 * up a speaker sees the prompt it was manifested with, and can't edit it). Moving, turning,
 * copying and deleting stay as for any object; a different sound is a new object.
 */
export const MEDIA_OBJECT_TYPES: ReadonlySet<string> = new Set(["picture", "sound", "sign"]);
export const FIXED_MEDIA_KEYS: ReadonlySet<string> = new Set(["type", "prompt", "asset", "media", "text"]);

/** Most co-creators a world can name. */
export const MAX_CO_CREATORS = 24;

/** Sanity bounds for any placed object (stops giant or far-flung griefing). */
export const OBJECT_LIMITS = { maxScale: 100, minScale: 0.02, maxXZ: 4000, minY: -500, maxY: 2000 } as const;

/** Kicks: fastest legal kick (KICK_SPEED 7 + lift 3 ≈ 7.6 today) and farthest legal landing. */
export const KICK_LIMITS = { maxSpeed: 12, maxSettleDistance: 40 } as const;

/**
 * A closed world (Phase 11, Q9): only its builders change anything in it. Everyone else
 * walks, talks and looks; they place nothing, move nothing and kick nothing. Origin is the
 * one closed world: it is Aweborn's own, "edited only by Alex and staff", and its builders
 * are named with the admin token (sync-service, `/api/player/origin/builder`).
 */
export function isClosedWorld(worldId: string | null | undefined): boolean {
  return worldId === ORIGIN_WORLD_ID;
}

/** Is this playerId the world's creator or one of its co-creators? */
export function isWorldOwnerId(
  id: string | null | undefined,
  roles: { creator?: string | null; coCreators?: readonly string[] | null },
): boolean {
  // A deleted player's marker is nobody: it owns nothing, whoever presents it
  if (!id || id === FORMER_PLAYER_ID) return false;
  if (roles.creator && roles.creator === id && roles.creator !== "system" && roles.creator !== "guest") return true;
  return Boolean(roles.coCreators?.includes(id));
}

/** May this actor move / rotate / scale / recolor / redo / delete this object? (`stage`: see `judgeObjectChange`.) */
export function canEditObject(actor: WorldActor, obj: Rec | { placedBy?: unknown } | undefined | null, stage?: Bounds | null): boolean {
  if (actor.owner) return true;
  if (!actor.id || !obj) return false;
  if (onStage(stage, obj)) return false;
  const placedBy = (obj as { placedBy?: unknown }).placedBy;
  // "" = unowned, FORMER_PLAYER_ID = its placer deleted their player: only the world's owners edit it
  if (typeof placedBy !== "string" || placedBy === "" || placedBy === FORMER_PLAYER_ID) return false;
  return placedBy === actor.id || Boolean(actor.mine?.includes(placedBy));
}

/**
 * OPEN MOVING (Alex, 2026-12-23: "Can you relax the constraint about moving objects? I want
 * to be able to move anything and everything for now. It's too limiting while there is no
 * one in."). While this is true, any saved player may pick up, move, turn and resize any
 * object in any world, whoever placed it. Deleting, recolouring and remaking stay with the
 * placer and the world's owners, the stage stays its owners', and guests still only kick.
 * Set it to false when worlds fill up and moving other people's things becomes griefing.
 */
export const OPEN_MOVING = true;

/** The keys a move writes: where it is, how it's turned, how big, and who is carrying it. */
export const MOVE_KEYS: ReadonlySet<string> = new Set(["x", "y", "z", "rotX", "rotY", "rotZ", "scaleX", "scaleY", "scaleZ", "carry", "kick"]);

/** May this actor pick this object up and move / turn / resize it? (`stage`: see `judgeObjectChange`.) */
export function canMoveObject(actor: WorldActor, obj: Rec | { placedBy?: unknown } | undefined | null, stage?: Bounds | null): boolean {
  if (canEditObject(actor, obj, stage)) return true;
  if (!OPEN_MOVING || !actor.id || !obj) return false;
  return !onStage(stage, obj);
}

/** May this actor create an object stamped with this `placedBy`? (No impersonation.) */
export function canPlaceAs(actor: WorldActor, placedBy: unknown): boolean {
  if (placedBy === "" || placedBy === undefined) return true; // unowned: only owners can edit it later
  if (typeof placedBy !== "string") return false;
  if (actor.id) return placedBy === actor.id;
  return placedBy.startsWith("guest");
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Positions and scales inside sane bounds (applies to everyone, owners included). */
export function isSaneObject(obj: Rec): boolean {
  for (const k of ["x", "y", "z", "rotX", "rotY", "rotZ", "scaleX", "scaleY", "scaleZ"]) {
    if (obj[k] !== undefined && !finite(obj[k])) return false;
  }
  const { maxScale, minScale, maxXZ, minY, maxY } = OBJECT_LIMITS;
  for (const k of ["scaleX", "scaleY", "scaleZ"]) {
    const s = obj[k];
    if (finite(s) && (Math.abs(s) > maxScale || Math.abs(s) < minScale)) return false;
  }
  if (finite(obj.x) && Math.abs(obj.x) > maxXZ) return false;
  if (finite(obj.z) && Math.abs(obj.z) > maxXZ) return false;
  if (finite(obj.y) && (obj.y < minY || obj.y > maxY)) return false;
  return true;
}

/** Deep equality for CRDT plain values (JSON-ish). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as Rec);
  const kb = Object.keys(b as Rec);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameValue((a as Rec)[k], (b as Rec)[k]));
}

/** Keys whose values differ between two records. */
export function changedKeys(before: Rec, after: Rec): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((k) => !sameValue(before[k], after[k]));
}

function isLegalKick(kick: unknown): boolean {
  if (!kick || typeof kick !== "object") return false;
  const { vx, vy, vz, t } = kick as Rec;
  if (!finite(vx) || !finite(vy) || !finite(vz) || !finite(t)) return false;
  return Math.hypot(vx, vy, vz) <= KICK_LIMITS.maxSpeed;
}

/**
 * A non-owner's change to someone else's object is only legal as part of a
 * kick: starting one (`kick` set on a resting object), or settling it (x/y/z
 * written and `kick` cleared, landing within reach of where it started).
 */
export function isKickChange(before: Rec, after: Rec): boolean {
  const keys = changedKeys(before, after);
  if (keys.length === 0) return true;
  if (keys.length === 1 && keys[0] === "kick") {
    return before.kick === undefined && isLegalKick(after.kick);
  }
  const settleKeys = new Set(["x", "y", "z", "kick"]);
  // Starting a kick from where it really is (a roaming creature isn't at its home spot):
  // the same reach as a landing, so it moves nothing further than a kick could
  if (keys.includes("kick") && keys.every((k) => settleKeys.has(k)) && before.kick === undefined && isLegalKick(after.kick)) {
    const [bx, by, bz, ax, ay, az] = [before.x, before.y, before.z, after.x, after.y, after.z];
    if (![bx, by, bz, ax, ay, az].every(finite)) return false;
    return Math.hypot((ax as number) - (bx as number), (ay as number) - (by as number), (az as number) - (bz as number)) <= KICK_LIMITS.maxSettleDistance;
  }
  if (keys.every((k) => settleKeys.has(k)) && before.kick !== undefined && after.kick === undefined) {
    const [bx, by, bz, ax, ay, az] = [before.x, before.y, before.z, after.x, after.y, after.z];
    if (![bx, by, bz, ax, ay, az].every(finite)) return false;
    return Math.hypot((ax as number) - (bx as number), (ay as number) - (by as number), (az as number) - (bz as number)) <= KICK_LIMITS.maxSettleDistance;
  }
  return false;
}

export type Verdict = "ok" | "revert";

/** Is this object's middle on the stage? */
export function onStage(stage: Bounds | null | undefined, obj: Rec | { x?: unknown; y?: unknown; z?: unknown } | undefined | null): boolean {
  if (!stage || !obj) return false;
  const { x, y, z } = obj as { x?: unknown; y?: unknown; z?: unknown };
  return finite(x) && finite(y) && finite(z) && inBounds(stage, x, y, z);
}

/**
 * The stage rule for someone who isn't an owner: nothing on the stage is theirs to
 * touch, and nothing of theirs goes onto it. One exception: a thing already in the
 * air from a kick may land there (refusing the landing would leave it hanging in
 * flight for everyone); the owners can remove it, and matches copy only the arena
 * the creators set up, never what the live stage happens to hold.
 */
export function breaksStage(stage: Bounds | null | undefined, before: Rec | undefined, after: Rec | undefined): boolean {
  if (!stage) return false;
  if (onStage(stage, before)) return true;
  if (!onStage(stage, after)) return false;
  return !(before !== undefined && before.kick !== undefined && after !== undefined && after.kick === undefined);
}

/**
 * Judge one object's change (undefined = absent). Does not count create budgets; callers do.
 * `stage`: the arena's bounds when the world has a game (shared/game.ts `stageOf`).
 */
export function judgeObjectChange(actor: WorldActor, before: Rec | undefined, after: Rec | undefined, stage?: Bounds | null): Verdict {
  if (before === undefined && after === undefined) return "ok";
  if (!actor.owner && breaksStage(stage, before, after)) return "revert";
  if (before === undefined) {
    // Create
    if (after && [...SERVER_ONLY_OBJECT_KEYS].some((k) => after[k] !== undefined)) return "revert";
    return after && canPlaceAs(actor, after.placedBy) && isSaneObject(after) ? "ok" : "revert";
  }
  if (after === undefined) {
    // Delete
    return canEditObject(actor, before) ? "ok" : "revert";
  }
  // Modify
  if (!isSaneObject(after)) return "revert";
  const keys = changedKeys(before, after);
  if (keys.length === 0) return "ok";
  // Nobody rewrites who placed a thing (or when): that would launder ownership.
  if (keys.includes("placedBy") || keys.includes("id")) return "revert";
  if (keys.some((k) => SERVER_ONLY_OBJECT_KEYS.has(k))) return "revert";
  if (typeof before.type === "string" && MEDIA_OBJECT_TYPES.has(before.type) && keys.some((k) => FIXED_MEDIA_KEYS.has(k))) return "revert";
  if (canEditObject(actor, before)) return "ok";
  // Open moving: anyone signed in may move what they may not otherwise edit (the stage was refused above)
  if (canMoveObject(actor, before) && keys.every((k) => MOVE_KEYS.has(k)) && (!keys.includes("kick") || after.kick === undefined)) return "ok";
  return isKickChange(before, after) ? "ok" : "revert";
}

/** Judge one key of meta / physics / terrain. */
export function judgeMapChange(actor: WorldActor, map: GuardedWorldMap, key: string, before: unknown, after: unknown): Verdict {
  if (sameValue(before, after)) return "ok";
  if (map === "meta" && SERVER_ONLY_META_KEYS.has(key)) return "revert";
  return actor.owner ? "ok" : "revert";
}

/** Clean a co-creator list from untrusted input: unique non-empty ids, never the creator, capped. */
export function cleanCoCreators(raw: unknown, creator: string): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") return null;
    const id = v.trim();
    if (!id || id.length > 64 || id === creator || id === FORMER_PLAYER_ID || id.startsWith("guest") || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_CO_CREATORS) break;
  }
  return out;
}

export type BuilderChange = { add: string } | { remove: string };
export type BuilderChangeResult =
  | { ok: true; next: string[]; changed: boolean }
  | { ok: false; error: "not_owner" | "bad_player" | "full" | "not_yours"; message: string };

/**
 * One change to a world's builders (Alex, 2026-11-07). The creator and every builder
 * may add builders; only the creator removes one, and anyone may step down. One
 * change at a time (not a whole list), so two builders acting at once can't undo
 * each other. `actorChars` is every character on the acting account.
 */
export function planBuilderChange(
  roles: { creator: string; coCreators?: readonly string[] | null },
  actorChars: readonly string[],
  change: BuilderChange,
): BuilderChangeResult {
  const list = [...(roles.coCreators ?? [])];
  if (!actorChars.some((id) => isWorldOwnerId(id, roles))) {
    return { ok: false, error: "not_owner", message: "Only this world’s creator and builders can change who builds here." };
  }
  const creatorSide = actorChars.includes(roles.creator);
  if ("add" in change) {
    const id = typeof change.add === "string" ? change.add.trim() : "";
    if (!id || id.length > 64 || id.startsWith("guest") || id === "system" || id === FORMER_PLAYER_ID) {
      return { ok: false, error: "bad_player", message: "Only saved players can build." };
    }
    // Already in (or one of your own characters: your account already has the rights)
    if (id === roles.creator || list.includes(id) || actorChars.includes(id)) return { ok: true, next: list, changed: false };
    if (list.length >= MAX_CO_CREATORS) return { ok: false, error: "full", message: `Up to ${MAX_CO_CREATORS} builders per world.` };
    return { ok: true, next: [...list, id], changed: true };
  }
  const id = change.remove;
  if (!list.includes(id)) return { ok: true, next: list, changed: false };
  if (!creatorSide && !actorChars.includes(id)) {
    return { ok: false, error: "not_yours", message: "Only the creator can remove other builders." };
  }
  return { ok: true, next: list.filter((b) => b !== id), changed: true };
}

/** Read a stored co-creator list (CRDT value) as an optional field for WorldEntry / WorldMeta. */
export function coCreatorsField(v: unknown): { coCreators?: string[] } {
  if (!Array.isArray(v)) return {};
  return { coCreators: v.filter((x): x is string => typeof x === "string") };
}
