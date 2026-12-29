import * as Y from "yjs";
import {
  GUARDED_WORLD_MAPS,
  judgeMapChange,
  judgeObjectChange,
  sameValue,
  type GuardedWorldMap,
  type Rec,
  type WorldActor,
} from "../../../shared/world-policy.js";
import { TERRAIN_EDITS_MAP, TERRAIN_EDIT_LIMITS, parseEditKey, validEditValue } from "../../../shared/terrain-edits.js";
import { findNudge } from "../../../shared/nudge.js";
import { stageOf, type Bounds } from "../../../shared/game.js";
import { cellLocked } from "../../../shared/arena.js";
import { approveText, isApprovedText } from "./approved-text.js";
import { isAdultFile } from "./adult-files.js";

/**
 * Server-side world write authority (Rough Draft M1, 2026-10-27).
 *
 * Clients still send raw Yjs updates (`world-update`, 0x04). Refusing an update
 * whole would break the sender's causal history (every later edit of theirs
 * would wait on the missing one forever), so instead we **apply it, then
 * revert** whatever the actor wasn't allowed to change, in a server
 * transaction that every client (the sender included) receives: the object
 * snaps back. This is ROADMAP's "client-side prediction with server
 * reconciliation", done per field. Phase 09 9F later replaces raw updates with
 * typed intents.
 *
 * The authority keeps a plain mirror of the last *accepted* state of
 * `objects`, `meta`, `physics` and `terrain`, refreshed lazily for whatever
 * changed (tracked from `afterTransaction`), so each check is O(changed).
 */

/** Origin of revert transactions (never a socket, so broadcasts reach everyone). */
export const AUTHORITY_ORIGIN = "authority";

export interface ApplyResult {
  reverted: number;
  /** New objects moved off another player's object (collision nudge, M7c). */
  nudged: number;
  /** Object ids / map keys that were reverted (for logs). */
  details: string[];
  /** Terrain changes refused because a match is running on that ground (Phase 10; owners included). */
  locked: number;
  /** Changes refused because the actor is playing a match (Phase 10; owners included). */
  playing: number;
  /** Changes refused because the world is closed and the actor is not one of its builders (Phase 11). */
  closed: number;
}

/** The terrain's size in cells from the stored `terrain.voxel` JSON, or null. */
function terrainSize(raw: unknown): [number, number, number] | null {
  if (typeof raw !== "string") return null;
  try {
    const size = (JSON.parse(raw) as { size?: unknown }).size;
    return Array.isArray(size) && size.length === 3 && size.every((v) => typeof v === "number" && Number.isFinite(v)) ? (size as [number, number, number]) : null;
  } catch {
    return null;
  }
}

const plain = (v: unknown): unknown => (v instanceof Y.AbstractType ? (v as Y.AbstractType<unknown>).toJSON() : v);

/** The fields of a placed object that name a file. */
const FILE_KEYS = ["asset", "stillAsset"] as const;
/** The fields of a world's meta that name a file (its music, its sound). */
const META_FILE_KEYS: ReadonlySet<string> = new Set(["music", "ambientSound"]);
/** Does this change put an 18+ file (adult-files.ts) somewhere new on the object? */
const bringsAdultFile = (before: Rec | undefined, after: Rec): boolean =>
  FILE_KEYS.some((k) => after[k] !== before?.[k] && isAdultFile(after[k]));

export class WorldAuthority {
  private readonly objectsType: Y.Map<unknown>;
  private readonly mapTypes = new Map<unknown, GuardedWorldMap>();
  private objects = new Map<string, Rec>();
  private maps = new Map<GuardedWorldMap, Rec>();
  private dirtyObjects = new Set<string>();
  private dirtyMaps = new Set<GuardedWorldMap>();
  // Terrain edits (M5d): a big sparse map, so it's mirrored and judged per key, never whole
  private readonly editsType: Y.Map<unknown>;
  private edits = new Map<string, unknown>();
  private dirtyEdits = new Set<string>();

  /**
   * `holdsAdult`: is this an 18+ world that holds adult content (adult-gate.ts)? Asked each time, because a
   * world comes to hold adult content while it is open. Only such a world may show words approved as 18+:
   * an 18+ world with nothing adult in it is open to everyone behind the door, so it gets none.
   * The same goes for 18+ files (adult-files.ts, 2026-12-23): a placed object, the world's music or its
   * sound may name one only in such a world. Anywhere else the change is reverted before it is kept, and
   * where it is accepted the server marks the object `adult` so every client loads the file through the gate.
   */
  constructor(private readonly doc: Y.Doc, private readonly holdsAdult: () => boolean = () => false) {
    this.objectsType = doc.getMap("objects");
    for (const name of GUARDED_WORLD_MAPS) this.mapTypes.set(doc.getMap(name), name);
    this.objectsType.forEach((v, id) => {
      const rec = plain(v);
      if (rec && typeof rec === "object") {
        this.objects.set(id, rec as Rec);
        // Signs already in the world are grandfathered (see approved-text.ts)
        const text = (rec as Rec).text;
        if (typeof text === "string") approveText(text, { persist: false, adult: this.holdsAdult() });
      }
    });
    for (const name of GUARDED_WORLD_MAPS) this.maps.set(name, doc.getMap(name).toJSON() as Rec);
    this.editsType = doc.getMap(TERRAIN_EDITS_MAP);
    this.editsType.forEach((v, k) => this.edits.set(k, v));
    doc.on("afterTransaction", this.track);
  }

  destroy(): void {
    this.doc.off("afterTransaction", this.track);
  }

  private track = (tr: Y.Transaction): void => {
    tr.changed.forEach((keys, type) => {
      if ((type as unknown) === this.objectsType) {
        keys.forEach((k) => k && this.dirtyObjects.add(k));
        return;
      }
      if ((type as unknown) === this.editsType) {
        keys.forEach((k) => k && this.dirtyEdits.add(k));
        return;
      }
      const item = (type as unknown as { _item?: { parent?: unknown; parentSub?: string | null } | null })._item;
      if (item && item.parent === this.objectsType && item.parentSub) {
        this.dirtyObjects.add(item.parentSub);
        return;
      }
      const name = this.mapTypes.get(type);
      if (name) this.dirtyMaps.add(name);
    });
  };

  private currentObject(id: string): Rec | undefined {
    const v = plain(this.objectsType.get(id));
    return v && typeof v === "object" ? (v as Rec) : undefined;
  }

  /** Accept everything changed since the last check (server-side writes) into the mirror. */
  private acceptDirty(): void {
    for (const id of this.dirtyObjects) {
      const cur = this.currentObject(id);
      if (cur) this.objects.set(id, cur);
      else this.objects.delete(id);
    }
    for (const name of this.dirtyMaps) this.maps.set(name, this.doc.getMap(name).toJSON() as Rec);
    for (const k of this.dirtyEdits) {
      const v = this.editsType.get(k);
      if (v === undefined) this.edits.delete(k);
      else this.edits.set(k, v);
    }
    this.dirtyObjects.clear();
    this.dirtyMaps.clear();
    this.dirtyEdits.clear();
  }

  /**
   * Apply a client's update as `actor`, then revert whatever it wasn't allowed
   * to change. `allowCreate` is asked once per legal new object (rate limit).
   *
   * `terrainLocks` (Phase 10, shared/arena.ts): the ground under the arenas of the matches
   * running in this world right now. A match keeps its own copy of the stage's objects, but
   * not of the ground, so while it runs nobody (owners included) digs or fills there, and
   * the whole ground is not reshaped.
   *
   * `playing` (Alex, 2026-12-23): the actor is in a running match. A match changes only its
   * own copy of the arena, so nothing they send changes the live world: every object, map
   * and terrain change in the update is reverted, owners included.
   *
   * `closed` (Phase 11, Q9; shared/world-policy.ts → isClosedWorld): the world is closed and
   * the actor is not one of its builders. Like `playing`, everything in the update is
   * reverted: they place nothing, move nothing, kick nothing.
   */
  apply(update: Uint8Array, origin: unknown, actor: WorldActor, allowCreate: () => boolean = () => true, terrainLocks: readonly Bounds[] = [], playing = false, closed = false): ApplyResult {
    // Either way nothing in the update is kept; `playing` wins the count when both hold
    const shut = closed && !playing;
    playing = playing || closed;
    this.acceptDirty();
    Y.applyUpdate(this.doc, update, origin);

    const objIds = [...this.dirtyObjects];
    const mapNames = [...this.dirtyMaps];
    const editKeys = [...this.dirtyEdits];
    this.dirtyObjects.clear();
    this.dirtyMaps.clear();
    this.dirtyEdits.clear();

    const fixes: Array<() => void> = [];
    const details: string[] = [];
    const created: Array<{ id: string; rec: Rec }> = [];
    let nudges = 0;
    let marks = 0;
    let locked = 0;
    let groundRefused = false;
    let inMatch = 0;
    // The stage (Phase 10): the arena's spot belongs to the owners. Read from the accepted meta (server-written).
    const stage = actor.owner ? null : stageOf(this.maps.get("meta")?.game);

    for (const id of objIds) {
      const before = this.objects.get(id);
      const after = this.currentObject(id);
      if (sameValue(before, after)) continue;
      let verdict = playing ? "revert" : judgeObjectChange(actor, before, after, stage);
      if (playing) inMatch++;
      // Words on a placed object must be ones the server checked (signs come from /api/player/lore)
      if (verdict === "ok" && after && typeof after.text === "string" && after.text !== before?.text && !isApprovedText(after.text, this.holdsAdult())) verdict = "revert";
      // An 18+ file stands only in an 18+ world that holds adult content (the same rule as 18+ words)
      if (verdict === "ok" && after && bringsAdultFile(before, after) && !this.holdsAdult()) verdict = "revert";
      if (verdict === "ok" && before === undefined && !allowCreate()) verdict = "revert";
      // Accepted with an 18+ file: the server's own mark, so every client asks for it through the gate
      if (verdict === "ok" && after && after.adult !== true && isAdultFile(after.asset)) {
        marks++;
        fixes.push(() => {
          const m = this.objectsType.get(id);
          if (m instanceof Y.Map) m.set("adult", true);
        });
      }
      if (verdict === "ok" && before === undefined && after) created.push({ id, rec: after });
      if (verdict === "revert") {
        details.push(`object:${id}`);
        fixes.push(() => {
          if (before === undefined) this.objectsType.delete(id);
          else {
            const m = new Y.Map<unknown>();
            for (const [k, v] of Object.entries(before)) m.set(k, v);
            this.objectsType.set(id, m);
          }
        });
      }
    }

    // Collision nudge (M7c): a new object on top of another player's moves to the nearest free spot
    if (created.length) {
      const others = [...this.objects.values()];
      const t = Date.now();
      for (const { id, rec } of created) {
        const spot = findNudge(rec, others);
        if (!spot) continue;
        details.push(`nudge:${id}`);
        nudges++;
        fixes.push(() => {
          const m = this.objectsType.get(id);
          if (!(m instanceof Y.Map)) return;
          m.set("nudge", { fx: rec.x, fz: rec.z, t });
          m.set("x", spot.x);
          m.set("z", spot.z);
        });
      }
    }

    for (const name of mapNames) {
      const before = this.maps.get(name) ?? {};
      const type = this.doc.getMap<unknown>(name);
      const after = type.toJSON() as Rec;
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      for (const key of keys) {
        // Reshaping the ground reshapes the arena's ground too: not while a match runs on it
        const groundLocked = name === "terrain" && key === "voxel" && terrainLocks.length > 0 && !sameValue(before[key], after[key]);
        if (playing && sameValue(before[key], after[key])) continue;
        // The world's music or sound as an 18+ file: only where 18+ files may stand (owners included)
        const adultRefused = name === "meta" && META_FILE_KEYS.has(key) && !sameValue(before[key], after[key]) && isAdultFile(after[key]) && !this.holdsAdult();
        if (!playing && !groundLocked && !adultRefused && judgeMapChange(actor, name, key, before[key], after[key]) === "ok") continue;
        if (playing) inMatch++;
        else if (groundLocked) { locked++; groundRefused = true; }
        details.push(`${name}.${key}`);
        const prev = before[key];
        fixes.push(() => {
          if (prev === undefined) type.delete(key);
          else type.set(key, prev);
        });
      }
    }

    if (editKeys.length) {
      let size = this.edits.size;
      let writes = 0;
      let refused = 0;
      const ground = terrainLocks.length > 0 ? terrainSize(this.maps.get("terrain")?.voxel) : null;
      for (const key of editKeys) {
        const before = this.edits.get(key);
        const after = this.editsType.get(key);
        if (before === after) continue;
        let ok = actor.owner && !playing;
        if (playing) inMatch++;
        // A refused reshape keeps its edits too (the reshape clears them all in the same update)
        if (ok && groundRefused) ok = false;
        if (ok && ground) {
          const cell = parseEditKey(key);
          if (cell && terrainLocks.some((l) => cellLocked(l, ground, cell[0], cell[1], cell[2]))) {
            ok = false;
            locked++;
          }
        }
        if (ok && after !== undefined) {
          const isNew = before === undefined;
          ok = parseEditKey(key) !== null && validEditValue(after) &&
            ++writes <= TERRAIN_EDIT_LIMITS.maxPerUpdate && (!isNew || size < TERRAIN_EDIT_LIMITS.maxEdits);
          if (ok && isNew) size++;
        } else if (ok && after === undefined) size--;
        if (ok) continue;
        refused++;
        fixes.push(() => {
          if (before === undefined) this.editsType.delete(key);
          else this.editsType.set(key, before);
        });
      }
      if (refused) details.push(`${TERRAIN_EDITS_MAP} x${refused}`);
    }

    if (fixes.length) this.doc.transact(() => fixes.forEach((f) => f()), AUTHORITY_ORIGIN);

    // Whatever stands now is the accepted state.
    for (const id of objIds) this.dirtyObjects.add(id);
    for (const name of mapNames) this.dirtyMaps.add(name);
    for (const k of editKeys) this.dirtyEdits.add(k);
    this.acceptDirty();

    return { reverted: fixes.length - nudges - marks, nudged: nudges, details, locked, playing: shut ? 0 : inMatch, closed: shut ? inMatch : 0 };
  }
}

/** Sliding-window limiter for object creates, keyed by socket (or anything). */
export class CreateLimiter<K extends object> {
  private hits = new WeakMap<K, number[]>();
  constructor(private readonly max = 60, private readonly windowMs = 30_000) {}

  take(key: K, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }
}
