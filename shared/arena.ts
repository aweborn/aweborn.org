/**
 * A match's own copy of the arena (Phase 10, Q1b; Alex, 2026-11-24: "We definitely don't
 * want an owner modifying mid-match actually change someone's running match").
 *
 * When a match starts the server copies what stands on the stage (the arena's box in the
 * live world) into the match's setup, so it is stored with the record. While the match
 * runs its players see and collide with that copy, whatever the owners do to the live
 * stage; a replay shows the arena as it was. The next match copies the stage again.
 *
 * What is copied: the placed objects whose middle is inside the arena's box, with what it
 * takes to draw and collide exactly as the live object does (its id, place, turn, size,
 * look, file, sign text, life). Never a mind (the persona stays in the live world), never
 * who placed it or the words it was made from, and nothing that is only motion (a kick in
 * flight, being carried): a copied object stands where it stood.
 *
 * What is not copied: the ground. The voxel terrain under the arena is locked instead
 * while a match runs there (`terrainLock`, enforced by the server's world authority).
 *
 * Pure and shared: the match host makes the copy, the client draws from it.
 */
import { boundsOf, inBounds, stageOf, type Bounds, type Game } from "./game.js";
import { SHAPES, SHAPE_SIZE, cleanColor } from "./library.js";
import type { MatchFrame } from "./match.js";

/** Most objects one match copies. Past it the ones farthest from the arena's middle are left out of the match (and counted in `cut`). */
export const ARENA_OBJECTS_MAX = 500;

/** One copied object: plain JSON, always with an id, a type and a place. */
export interface ArenaObject { id: string; type: string; x: number; y: number; z: number; [key: string]: unknown }

export interface ArenaCopy {
  objects: ArenaObject[];
  /** How many objects on the stage did not fit (ARENA_OBJECTS_MAX): they are not part of this match. */
  cut?: number;
}

type Rec = Record<string, unknown>;
const NUMBERS = ["rotX", "rotY", "rotZ", "scaleX", "scaleY", "scaleZ", "volume"] as const;
const STRINGS = ["material", "color", "asset", "media", "stillAsset"] as const;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The life settings as plain data (mode, pace, roam radius…): small, numbers and short strings only. */
function plainLife(v: unknown): Rec | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const out: Rec = {};
  for (const [k, x] of Object.entries(v as Rec).slice(0, 12)) {
    if (finite(x) || typeof x === "boolean") out[k] = x;
    else if (typeof x === "string") out[k] = x.slice(0, 40);
  }
  return out;
}

/**
 * The stage as a match keeps it: every placed object whose middle is inside the game's
 * arena, nearest the arena's middle first (so the cap cuts the outskirts, and the order
 * doesn't depend on how the world happens to list them).
 */
export function snapshotArena(objects: Iterable<Rec>, game: Game): ArenaCopy {
  const stage = stageOf(game);
  const mid = game.arena?.at;
  if (!stage || !mid) return { objects: [] };
  const found: { o: ArenaObject; d: number }[] = [];
  for (const o of objects) {
    const { id, type, x, y, z } = o;
    if (typeof id !== "string" || !id || typeof type !== "string" || !finite(x) || !finite(y) || !finite(z)) continue;
    if (!inBounds(stage, x, y, z)) continue;
    const copy: ArenaObject = { id: id.slice(0, 64), type: type.slice(0, 40), x, y, z };
    for (const k of NUMBERS) if (finite(o[k])) copy[k] = o[k];
    for (const k of STRINGS) if (typeof o[k] === "string") copy[k] = (o[k] as string).slice(0, 200);
    if (typeof o.loop === "boolean") copy.loop = o.loop;
    // A sign's words are part of how it is drawn (they passed the server's text check when it was placed)
    if (typeof o.text === "string") copy.text = o.text.slice(0, 700);
    const life = plainLife(o.life);
    if (life) copy.life = life;
    found.push({ o: copy, d: (x - mid[0]) ** 2 + (y - mid[1]) ** 2 + (z - mid[2]) ** 2 });
  }
  found.sort((a, b) => a.d - b.d || (a.o.id < b.o.id ? -1 : a.o.id > b.o.id ? 1 : 0));
  const kept = found.slice(0, ARENA_OBJECTS_MAX).map((f) => f.o);
  return found.length > kept.length ? { objects: kept, cut: found.length - kept.length } : { objects: kept };
}

/**
 * What someone inside a match (or looking at one) is shown instead of the live world's
 * objects: everything live that is **not** on the stage and not one of the copied
 * objects, plus the copy. So an object added to the stage after the start is not there,
 * and one moved, recoloured, kicked or removed since is still where and how it was.
 * `make` turns a copied object into whatever the caller draws.
 */
export function arenaView<T extends { id: string; x: number; y: number; z: number }>(live: ReadonlyMap<string, T>, stage: Bounds, copy: readonly ArenaObject[], make: (o: ArenaObject) => T): Map<string, T> {
  const ids = new Set(copy.map((o) => o.id));
  const out = new Map<string, T>();
  for (const [id, o] of live) {
    if (ids.has(id) || inBounds(stage, o.x, o.y, o.z)) continue;
    out.set(id, o);
  }
  for (const o of copy) out.set(o.id, make(o));
  return out;
}

// ── Building inside a match (Alex, 2026-12-23) ─────────────────────────
//
// "Build together" needs players to build during the match. What they build goes into the
// match's own copy of the arena, never into the live world: the server takes a `build`
// intent, checks it, records it as a control input on that tick and tells everyone in the
// match and everyone watching. Nothing is saved back when the match ends (Q1b); the record
// keeps every piece, so a replay shows the build grow (the hard rule).
//
// Rough-draft choices, all changeable: a switch per game, on for build together and off
// for the other templates until its creators turn it on; only blocks and
// basic shapes (nothing generated, no sounds, signs or living things); a piece is placed
// or removed, not moved; anyone in the match may remove a piece built in it; the referee
// does not score what is built.

/** Most built pieces standing in one match at a time. */
export const MATCH_BUILD_MAX = 300;
/** How far from where the server last saw the player a piece may be placed (metres). */
export const MATCH_BUILD_REACH_M = 16;
/** Most build actions one player may make in any ten seconds. */
export const MATCH_BUILD_PER_10S = 40;
export const MATCH_BUILD_KIND_NOTICE = "Only blocks and shapes can be built in a match for now.";
export const MATCH_BUILD_OUTSIDE_NOTICE = "Build inside the arena.";
export const MATCH_BUILD_FULL_NOTICE = "This match's build is full.";

/**
 * Does this game let its players build during a match? The creators' switch
 * (`settings.build`: on by default for build together, off for the other templates). A
 * game saved before the switch existed has none: build together builds, the others don't.
 */
export function canBuildInMatch(game: Game | null | undefined): boolean {
  if (!game) return false;
  const on: unknown = (game.settings as { build?: unknown } | undefined)?.build;
  return typeof on === "boolean" ? on : game.template === "build-together";
}

/** Ids of pieces built in a match: `built:<slot>:<n>`, given by the server. Never an id from the live world. */
export const isBuiltId = (id: string): boolean => id.startsWith("built:");
export const builtId = (slot: number, n: number): string => `built:${slot}:${n}`;

export type BuildOp = { op: "add"; obj: ArenaObject } | { op: "remove"; id: string };

/**
 * A piece a player asks to build, as the match keeps it: a block or a basic shape inside
 * the arena, with nothing but its place, turn, size, material and colour. Null when it is
 * not one of those (the caller says why). `id` is the server's.
 */
export function cleanBuild(raw: unknown, game: Game, id: string): ArenaObject | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Rec;
  const stage = stageOf(game);
  const { type, x, y, z } = o;
  if (!stage || typeof type !== "string" || !finite(x) || !finite(y) || !finite(z)) return null;
  if (type !== "block" && !SHAPES.some((s) => s.id === type)) return null;
  if (!inBounds(stage, x, y, z)) return null;
  const size = (v: unknown): number => (type === "block" ? 1 : finite(v) ? Math.min(SHAPE_SIZE.max, Math.max(SHAPE_SIZE.min, v)) : SHAPE_SIZE.start);
  const cm = (v: number): number => Math.round(v * 100) / 100;
  return {
    id, type, x: cm(x), y: cm(y), z: cm(z),
    rotX: 0, rotY: finite(o.rotY) ? cm(o.rotY) : 0, rotZ: 0,
    scaleX: size(o.scaleX), scaleY: size(o.scaleY), scaleZ: size(o.scaleZ),
    material: typeof o.material === "string" ? o.material.slice(0, 40) : "default",
    color: cleanColor(o.color),
  };
}

/** Is the place a player asked to build at outside the arena (so the refusal can say so)? */
export function buildOutside(raw: Record<string, unknown>, game: Game): boolean {
  const stage = stageOf(game);
  const { x, y, z } = raw;
  return stage !== null && finite(x) && finite(y) && finite(z) && !inBounds(stage, x, y, z);
}

/** The arena after one build action (a new list; an add with a known id replaces that piece). */
export function applyBuild(objects: readonly ArenaObject[], b: BuildOp): ArenaObject[] {
  if (b.op === "remove") return objects.filter((o) => o.id !== b.id);
  return [...objects.filter((o) => o.id !== b.obj.id), b.obj];
}

/** How many build actions a record holds up to and including `tick`. */
export function buildCount(frames: readonly MatchFrame[], tick = Infinity): number {
  let n = 0;
  for (const f of frames) {
    if (f.t > tick) break;
    for (const c of f.c ?? []) if (c.type === "build") n++;
  }
  return n;
}

/** A match's arena at `tick`: the copy it started with plus everything built (and removed) since. */
export function arenaAt(start: readonly ArenaObject[], frames: readonly MatchFrame[], tick = Infinity): ArenaObject[] {
  let out = [...start];
  for (const f of frames) {
    if (f.t > tick) break;
    for (const c of f.c ?? []) {
      if (c.type === "build") out = applyBuild(out, c.op === "add" ? { op: "add", obj: c.obj } : { op: "remove", id: c.id });
    }
  }
  return out;
}

// ── The ground under the arena: locked while a match runs ──────────────

/** How far past the arena's sides the lock reaches (cells): a hole dug right at the edge changes the arena's rim. */
export const TERRAIN_LOCK_MARGIN = 1;

/**
 * The columns of terrain a running match locks: the arena's footprint (plus a margin),
 * from the bottom of the world up to the arena's top. Below the floor counts too: the
 * ground players stand on is the cells under it. Null when the game has no arena.
 */
export function terrainLock(game: Game | null | undefined): Bounds | null {
  if (!game?.arena) return null;
  const b = boundsOf(game.arena);
  const m = TERRAIN_LOCK_MARGIN;
  return { minX: b.minX - m, maxX: b.maxX + m, minY: -Infinity, maxY: b.maxY + m, minZ: b.minZ - m, maxZ: b.maxZ + m };
}

/** The middle of a terrain cell in world coordinates (the terrain is centred on the world's origin; cell j spans y = j … j + 1). */
export function terrainCellMiddle(size: readonly [number, number, number], gi: number, j: number, gk: number): [number, number, number] {
  return [gi - size[0] / 2 + 0.5, j + 0.5, gk - size[2] / 2 + 0.5];
}

/** Is this terrain cell one a running match locks? */
export function cellLocked(lock: Bounds | null, size: readonly [number, number, number], gi: number, j: number, gk: number): boolean {
  if (!lock) return false;
  const [x, y, z] = terrainCellMiddle(size, gi, j, gk);
  return x >= lock.minX && x <= lock.maxX && y <= lock.maxY && z >= lock.minZ && z <= lock.maxZ;
}

/**
 * What a player is told when they try to build, move or remove something while playing a
 * match (Alex, 2026-12-23): a match changes only its own copy, so nothing a player does in
 * one reaches the live world. The server's world authority refuses it, owners included.
 */
export const MATCH_BUILD_NOTICE = "You're in a match. Building is off until it ends.";

/** What an owner is told when the lock refuses them. */
export const TERRAIN_LOCK_NOTICE = "A match is running here. The arena's ground can be changed when it ends, or hold the queue first.";
