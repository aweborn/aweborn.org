/**
 * Aweborn — World Store
 *
 * Zustand store for the currently active World CRDT (Layer 2).
 * Provides reactive access to world meta, physics, objects, terrain,
 * and chat — all backed by the Y.Doc synced with the server.
 *
 * This store is only active when the player has entered a world.
 */

import type { BlueprintDraft, BlueprintSky } from '@aweborn/shared/blueprint';
import { serverNow } from "../lib/serverClock";
import { create } from "zustand";
import * as Y from "yjs";
import type {
  WorldMeta,
  PhysicsParams,
  PlacedObject,
  ChatMessage,
} from "@aweborn/shared/crdt-schema";
import { DEFAULT_PHYSICS, worldSoundFields } from "@aweborn/shared/crdt-schema";
import { progress } from "./progressStore";
import { cleanColor } from "@aweborn/shared/library";
import { coCreatorsField } from "@aweborn/shared/world-policy";
import { gameField, type Bounds } from "@aweborn/shared/game";
import { arenaView, type ArenaObject } from "@aweborn/shared/arena";
import { TERRAIN_EDITS_MAP, TERRAIN_EDIT_LIMITS, editKey } from "@aweborn/shared/terrain-edits";
import { changeTerrainEdits, resetTerrainEdits, terrainCellAt } from "./worldVoxels";

interface WorldState {
  /** World metadata */
  meta: WorldMeta | null;

  /** Physics parameters for this world */
  physics: PhysicsParams;

  /**
   * The placed objects to draw, collide with and act on. Normally the live world's. While a
   * match's arena copy is set (`setArenaCopy`): the live objects off the stage plus the
   * copy on it, so nothing an owner does to the stage reaches a running match (Phase 10).
   */
  objects: Map<string, PlacedObject>;
  /** The live world's objects, always (the doc's truth). Only what must ignore a match's copy reads this. */
  liveObjects: Map<string, PlacedObject>;
  /** A match's own copy of the arena, while this player plays it or looks at it (shared/arena.ts). */
  arenaCopy: ArenaCopyView | null;

  /** Chat messages */
  chat: ChatMessage[];

  /** Terrain seed */
  terrainSeed: number;

  /** Manifested voxel terrain params (Phase 07); everyone regenerates the same grid from them */
  voxelTerrain: VoxelTerrain | null;
  /** Shaped sky/lighting (null = the daylight default) */
  sky: BlueprintSky | null;

  /** Whether the world doc is loaded and synced */
  loaded: boolean;

  // ── Actions ──

  /** Load world state from a Y.Doc (`fallbackMeta`: shown until the doc has synced its own) */
  loadFromDoc: (doc: Y.Doc, fallbackMeta?: WorldMeta | null) => void;

  /** Place a new object in the world */
  placeObject: (
    doc: Y.Doc,
    type: string,
    position: { x: number; y: number; z: number },
    rotation?: { x: number; y: number; z: number },
    scale?: { x: number; y: number; z: number },
    material?: string
  ) => string;

  /** Remove an object from the world */
  removeObject: (doc: Y.Doc, objectId: string) => void;


  /** Update physics parameters */
  updatePhysics: (doc: Y.Doc, params: Partial<PhysicsParams>) => void;

  /** Reset store state (on world exit) */
  reset: () => void;
}

function readMeta(doc: Y.Doc): WorldMeta | null {
  const meta = doc.getMap("meta");
  const name = meta.get("name") as string | undefined;
  if (!name) return null;
  const parentWorldId = meta.get("parentWorldId") as string | undefined;
  const allowPortals = meta.get("allowPortals") as boolean | undefined;
  return {
    name,
    creator: (meta.get("creator") as string) ?? "",
    createdAt: (meta.get("createdAt") as number) ?? 0,
    color: (meta.get("color") as string) ?? "#ffffff",
    solidified: (meta.get("solidified") as boolean) ?? false,
    ...(parentWorldId ? { parentWorldId } : {}),
    ...(allowPortals !== undefined ? { allowPortals } : {}),
    ...worldSoundFields(meta.get("music"), meta.get("ambientSound")),
    ...coCreatorsField(meta.get("coCreators")),
    ...gameField(meta.get("game")),
  };
}

function readPhysics(doc: Y.Doc): PhysicsParams {
  const physics = doc.getMap("physics");
  return {
    gravityX: (physics.get("gravityX") as number) ?? DEFAULT_PHYSICS.gravityX,
    gravityY: (physics.get("gravityY") as number) ?? DEFAULT_PHYSICS.gravityY,
    gravityZ: (physics.get("gravityZ") as number) ?? DEFAULT_PHYSICS.gravityZ,
    friction: (physics.get("friction") as number) ?? DEFAULT_PHYSICS.friction,
    airResistance: (physics.get("airResistance") as number) ?? DEFAULT_PHYSICS.airResistance,
    bounceCoefficient: (physics.get("bounceCoefficient") as number) ?? DEFAULT_PHYSICS.bounceCoefficient,
    waterLevel: (physics.get("waterLevel") as number) ?? DEFAULT_PHYSICS.waterLevel,
  };
}

function readObjects(doc: Y.Doc): Map<string, PlacedObject> {
  const objects = new Map<string, PlacedObject>();
  const objectsMap = doc.getMap("objects");
  objectsMap.forEach((value, key) => {
    const m = value as Y.Map<unknown>;
    objects.set(key, {
      id: (m.get("id") as string) ?? key,
      type: (m.get("type") as string) ?? "cube",
      x: (m.get("x") as number) ?? 0,
      y: (m.get("y") as number) ?? 0,
      z: (m.get("z") as number) ?? 0,
      rotX: (m.get("rotX") as number) ?? 0,
      rotY: (m.get("rotY") as number) ?? 0,
      rotZ: (m.get("rotZ") as number) ?? 0,
      scaleX: (m.get("scaleX") as number) ?? 1,
      scaleY: (m.get("scaleY") as number) ?? 1,
      scaleZ: (m.get("scaleZ") as number) ?? 1,
      material: (m.get("material") as string) ?? "default",
      color: (m.get("color") as string) ?? undefined,
      placedBy: (m.get("placedBy") as string) ?? "",
      placedAt: (m.get("placedAt") as number) ?? 0,
      kick: (m.get("kick") as PlacedObject["kick"]) ?? undefined,
      carry: (m.get("carry") as PlacedObject["carry"]) ?? undefined,
      nudge: (m.get("nudge") as PlacedObject["nudge"]) ?? undefined,
      asset: (m.get("asset") as string) ?? undefined,
      prompt: (m.get("prompt") as string) ?? undefined,
      planKey: (m.get("planKey") as string) ?? undefined,
      media: (m.get("media") as PlacedObject["media"]) ?? undefined,
      loop: (m.get("loop") as boolean) ?? undefined,
      volume: (m.get("volume") as number) ?? undefined,
      text: (m.get("text") as string) ?? undefined,
      // Life & minds (Phase 07): plain JSON values; life is re-cleaned where it's used
      life: (m.get("life") as PlacedObject["life"]) ?? undefined,
      stillAsset: (m.get("stillAsset") as string) ?? undefined,
      mind: (m.get("mind") as PlacedObject["mind"]) ?? undefined,
    });
  });
  return objects;
}

/** A match's arena copy, ready to draw: the stage's box, and each copied object as a placed object (made once, so nothing re-renders while the live world changes). */
export interface ArenaCopyView { key: string; stage: Bounds; objects: ArenaObject[]; made: Map<string, PlacedObject> }

const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** A copied object as the renderers and colliders take it (the same defaults as `readObjects`). Nobody placed it: only owners could edit it, and it is not in the doc anyway. */
function placedFromArena(o: ArenaObject): PlacedObject {
  return {
    id: o.id, type: o.type, x: o.x, y: o.y, z: o.z,
    rotX: num(o.rotX, 0), rotY: num(o.rotY, 0), rotZ: num(o.rotZ, 0),
    scaleX: num(o.scaleX, 1), scaleY: num(o.scaleY, 1), scaleZ: num(o.scaleZ, 1),
    material: str(o.material) ?? "default", color: str(o.color),
    placedBy: "", placedAt: 0,
    asset: str(o.asset), media: str(o.media) as PlacedObject["media"],
    loop: typeof o.loop === "boolean" ? o.loop : undefined,
    volume: typeof o.volume === "number" ? o.volume : undefined,
    text: str(o.text),
    life: (o.life as PlacedObject["life"]) ?? undefined,
    stillAsset: str(o.stillAsset),
  };
}

const viewOf = (live: Map<string, PlacedObject>, copy: ArenaCopyView | null): Map<string, PlacedObject> =>
  copy ? arenaView(live, copy.stage, copy.objects, (o) => copy.made.get(o.id)!) : live;

/**
 * Show a match's own copy of the arena instead of the live stage (null = the live world
 * again). `key` names the copy (the match id), so setting the same one twice does nothing.
 * Only the view changes: the world doc is never touched.
 */
export function setArenaCopy(copy: { key: string; stage: Bounds; objects: ArenaObject[] } | null): void {
  const s = useWorldStore.getState();
  if ((s.arenaCopy?.key ?? null) === (copy?.key ?? null)) return;
  const next: ArenaCopyView | null = copy ? { ...copy, made: new Map(copy.objects.map((o) => [o.id, placedFromArena(o)])) } : null;
  useWorldStore.setState({ arenaCopy: next, objects: viewOf(s.liveObjects, next) });
}

type VoxelTerrain = BlueprintDraft["terrain"];

/** Stored as a JSON string so concurrent writes replace it whole (last writer wins). */
function readVoxelTerrain(doc: Y.Doc): VoxelTerrain | null {
  const raw = doc.getMap("terrain").get("voxel");
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as VoxelTerrain;
  } catch {
    return null;
  }
}

function readSky(doc: Y.Doc): BlueprintSky | null {
  const raw = doc.getMap("terrain").get("sky");
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as BlueprintSky;
  } catch {
    return null;
  }
}

/**
 * Manifest the terrain (and its sky): every client regenerates the same grid (shared/voxel.ts).
 * Clears dig/fill edits when the ground's shape changes (they belong to the old ground); a change
 * to how blocks are drawn only (smooth ↔ blocks, M5e) keeps them.
 */
export function setVoxelTerrain(doc: Y.Doc, terrain: VoxelTerrain, sky?: BlueprintSky | null): void {
  doc.transact(() => {
    const m = doc.getMap("terrain");
    const before = m.get("voxel");
    const next = JSON.stringify(terrain);
    m.set("voxel", next);
    if (sky) m.set("sky", JSON.stringify(sky));
    else m.delete("sky");
    if (before !== next && !sameBase(before, terrain)) doc.getMap(TERRAIN_EDITS_MAP).clear();
  });
}

/**
 * Hand edits (dig, fill) stay as long as the ground's base does: worlds grow by adding
 * features (2026-11-08), and adding a hill mustn't erase everyone's digging. Only a new
 * size or seed (a different ground altogether) clears them.
 */
function sameBase(before: unknown, next: VoxelTerrain): boolean {
  if (typeof before !== "string") return false;
  try {
    const b = JSON.parse(before) as VoxelTerrain;
    return b.seed === next.seed && JSON.stringify(b.size) === JSON.stringify(next.size);
  } catch {
    return false;
  }
}

/** Draw one solid block smooth or as blocks (owners; M5e). Same cells, so edits stay. */
export function setBlockSurface(doc: Y.Doc, terrain: VoxelTerrain, sky: BlueprintSky | null, blockId: string, smooth: boolean): void {
  const blocks = terrain.blocks.map((b) => {
    if (b.id !== blockId) return b;
    const { surface: _surface, ...rest } = b;
    return smooth ? { ...rest, surface: "smooth" as const } : rest;
  });
  setVoxelTerrain(doc, { ...terrain, blocks }, sky);
}

/**
 * Dig or fill one terrain cell (Rough Draft M5d): `v` 0 = air, n = blocks[n - 1].
 * Setting a cell back to what the generator made deletes its edit. Owners only
 * (the server reverts anyone else). False if the world's edit cap is reached.
 */
export function editTerrainCell(doc: Y.Doc, t: VoxelTerrain, gi: number, j: number, gk: number, v: number): boolean {
  if (j < 1 || j >= t.size[1] || gi < 0 || gk < 0 || gi >= t.size[0] || gk >= t.size[2]) return false;
  const map = doc.getMap(TERRAIN_EDITS_MAP);
  const key = editKey(gi, j, gk);
  if (v === terrainCellAt(t, gi, j, gk, false)) {
    if (map.has(key)) map.delete(key);
    return true;
  }
  if (!map.has(key) && map.size >= TERRAIN_EDIT_LIMITS.maxEdits) return false;
  map.set(key, v);
  return true;
}

function readChat(doc: Y.Doc): ChatMessage[] {
  const chat = doc.getArray("chat");
  const messages: ChatMessage[] = [];
  for (let i = 0; i < chat.length; i++) {
    const msg = chat.get(i) as Record<string, unknown>;
    messages.push({
      sender: (msg.sender as string) ?? "",
      text: (msg.text as string) ?? "",
      t: (msg.t as number) ?? 0,
      // A mind's line: its voice clip, body clip, who it answers
      ...(typeof msg.voice === "string" && /^[a-f0-9]{64}\.(mp3|wav)$/.test(msg.voice) ? { voice: msg.voice } : {}),
      ...(msg.anim === "talk" || msg.anim === "emote" ? { anim: msg.anim } : {}),
      ...(typeof msg.to === "string" ? { to: msg.to } : {}),
    });
  }
  return messages;
}

export const useWorldStore = create<WorldState>((set, get) => ({
  meta: null,
  physics: { ...DEFAULT_PHYSICS },
  objects: new Map(),
  liveObjects: new Map(),
  arenaCopy: null,
  chat: [],
  terrainSeed: 0,
  voxelTerrain: null,
  sky: null,
  loaded: false,

  loadFromDoc: (doc, fallbackMeta = null) => {
    const edits = doc.getMap(TERRAIN_EDITS_MAP);
    const voxelTerrain = readVoxelTerrain(doc);
    // The edit overlay first, so the first frame already shows the dug/filled ground
    resetTerrainEdits(voxelTerrain, edits.entries());
    // Read initial state
    const live = readObjects(doc);
    set({
      meta: readMeta(doc) ?? fallbackMeta,
      physics: readPhysics(doc),
      liveObjects: live,
      objects: viewOf(live, get().arenaCopy),
      chat: readChat(doc),
      terrainSeed: (doc.getMap("terrain").get("seed") as number) ?? 0,
      voxelTerrain,
      sky: readSky(doc),
      loaded: true,
    });

    // Observe changes
    doc.getMap("meta").observeDeep(() => set({ meta: readMeta(doc) ?? fallbackMeta }));
    doc.getMap("physics").observeDeep(() => set({ physics: readPhysics(doc) }));
    doc.getMap("objects").observeDeep(() => {
      const now = readObjects(doc);
      set({ liveObjects: now, objects: viewOf(now, get().arenaCopy) });
    });
    doc.getArray("chat").observe(() => set({ chat: readChat(doc) }));
    doc.getMap("terrain").observe((ev) => {
      const t = readVoxelTerrain(doc);
      if (ev.keysChanged.has("voxel")) resetTerrainEdits(t, edits.entries());
      set({ voxelTerrain: t, sky: readSky(doc) });
    });
    // Dig/fill (M5d): only the changed cells, never the whole map
    edits.observe((ev) => {
      changeTerrainEdits([...ev.keysChanged].map((k) => [k, edits.get(k)] as [string, unknown]));
    });
  },

  placeObject: (doc, type, position, rotation, scale, material) => {
    const id = `obj-${Math.random().toString(36).slice(2, 8)}`;
    const objectsMap = doc.getMap("objects");

    doc.transact(() => {
      const objMap = new Y.Map();
      objMap.set("id", id);
      objMap.set("type", type);
      objMap.set("x", position.x);
      objMap.set("y", position.y);
      objMap.set("z", position.z);
      objMap.set("rotX", rotation?.x ?? 0);
      objMap.set("rotY", rotation?.y ?? 0);
      objMap.set("rotZ", rotation?.z ?? 0);
      objMap.set("scaleX", scale?.x ?? 1);
      objMap.set("scaleY", scale?.y ?? 1);
      objMap.set("scaleZ", scale?.z ?? 1);
      objMap.set("material", material ?? "default");
      objMap.set("placedBy", "");  // Will be set by caller
      objMap.set("placedAt", Date.now());
      objectsMap.set(id, objMap);
    });

    return id;
  },

  removeObject: (doc, objectId) => {
    doc.getMap("objects").delete(objectId);
  },

  updatePhysics: (doc, params) => {
    const physics = doc.getMap("physics");
    doc.transact(() => {
      for (const [key, value] of Object.entries(params)) {
        physics.set(key, value);
      }
    });
  },

  reset: () => {
    resetTerrainEdits(null);
    set({ voxelTerrain: null, sky: null,
      meta: null,
      physics: { ...DEFAULT_PHYSICS },
      objects: new Map(),
      liveObjects: new Map(),
      arenaCopy: null,
      chat: [],
      terrainSeed: 0,
      loaded: false,
    });
  },
}));

// ── Event-sourced physics (Phase 07): 2 CRDT writes per kick ─────────

/**
 * Start a kick: every client simulates the flight from the object's x/y/z. `at` is where
 * it really is when that isn't x/y/z (a roaming creature), so the flight starts there.
 * `by` (the kicker) writes the landing; anyone else only if the kicker never does.
 */
export function kickObject(doc: Y.Doc, objectId: string, v: { vx: number; vy: number; vz: number }, by?: string, at?: { x: number; y: number; z: number }): void {
  const m = doc.getMap("objects").get(objectId) as Y.Map<unknown> | undefined;
  if (!m || m.get("kick")) return; // already flying
  doc.transact(() => {
    if (at) {
      m.set("x", at.x);
      m.set("y", at.y);
      m.set("z", at.z);
    }
    m.set("kick", { ...v, t: serverNow(), ...(by ? { by } : {}) });
  });
}

/** Settle a kick: write the landing spot and clear it. Idempotent (same result on every client). */
export function settleObject(doc: Y.Doc, objectId: string, pos: { x: number; y: number; z: number }): void {
  const m = doc.getMap("objects").get(objectId) as Y.Map<unknown> | undefined;
  if (!m || !m.get("kick")) return;
  doc.transact(() => {
    m.set("x", pos.x);
    m.set("y", pos.y);
    m.set("z", pos.z);
    m.delete("kick");
  });
}

/** Place a generated model (Phase 07) in the world CRDT. */
export function placeModel(
  doc: Y.Doc,
  asset: string,
  prompt: string,
  position: { x: number; y: number; z: number },
  placedBy: string,
  opts: { scale?: number; rotY?: number; planKey?: string } = {},
): string {
  const id = `obj-${Math.random().toString(36).slice(2, 8)}`;
  doc.transact(() => {
    const m = new Y.Map();
    m.set("id", id);
    m.set("type", "model");
    m.set("x", position.x);
    m.set("y", position.y);
    m.set("z", position.z);
    m.set("rotX", 0);
    m.set("rotY", opts.rotY ?? 0);
    m.set("rotZ", 0);
    m.set("scaleX", opts.scale ?? 1);
    m.set("scaleY", opts.scale ?? 1);
    m.set("scaleZ", opts.scale ?? 1);
    m.set("material", "default");
    m.set("placedBy", placedBy);
    if (opts.planKey) m.set("planKey", opts.planKey);
    m.set("placedAt", Date.now());
    m.set("asset", asset);
    m.set("prompt", prompt.slice(0, 600));
    doc.getMap("objects").set(id, m);
  });
  if (!opts.planKey) progress.use("place");
  return id;
}

/**
 * Place a picture, a sounding orb or a lore sign (Rough Draft M5). `rotY`
 * turns a picture/sign to face the player who placed it.
 */
export function placeMedia(
  doc: Y.Doc,
  item:
    | { type: "picture"; asset: string; prompt: string }
    | { type: "sound"; asset: string; prompt: string; media: "sound" | "music" | "voice"; loop: boolean }
    | { type: "sign"; text: string; prompt: string },
  position: { x: number; y: number; z: number },
  placedBy: string,
  rotY = 0,
): string {
  const id = `obj-${Math.random().toString(36).slice(2, 8)}`;
  doc.transact(() => {
    const m = new Y.Map();
    m.set("id", id);
    m.set("type", item.type);
    m.set("x", position.x);
    m.set("y", position.y);
    m.set("z", position.z);
    m.set("rotX", 0);
    m.set("rotY", rotY);
    m.set("rotZ", 0);
    m.set("scaleX", 1);
    m.set("scaleY", 1);
    m.set("scaleZ", 1);
    m.set("material", "default");
    m.set("placedBy", placedBy);
    m.set("placedAt", Date.now());
    m.set("prompt", item.prompt.slice(0, 600));
    if (item.type !== "sign") m.set("asset", item.asset);
    if (item.type === "sound") {
      m.set("media", item.media);
      m.set("loop", item.loop);
      m.set("volume", 0.8);
    }
    if (item.type === "sign") m.set("text", item.text.slice(0, 700));
    doc.getMap("objects").set(id, m);
  });
  progress.use("place");
  return id;
}

/** The world's own sound (creators and co-creators only; the server reverts anyone else). Null clears it. */
export function setWorldSound(doc: Y.Doc, asset: string | null): void {
  const meta = doc.getMap("meta");
  if (asset) meta.set("ambientSound", asset);
  else meta.delete("ambientSound");
}

/** The world's music (2026-11-03): one long loop, heard inside and from space. Owners only, like the world sound. Null clears it. */
export function setWorldMusic(doc: Y.Doc, asset: string | null): void {
  const meta = doc.getMap("meta");
  if (asset) meta.set("music", asset);
  else meta.delete("music");
}

/**
 * Place a Library item (a block or a basic shape) in the world CRDT. Free: no
 * server involved, so it works offline and syncs when the connection is back.
 */
function placeLibraryItem(
  doc: Y.Doc,
  item: { type: string; material: string; label: string; color: string; scale: number; rotY?: number },
  position: { x: number; y: number; z: number },
  placedBy: string,
): string {
  const id = `obj-${Math.random().toString(36).slice(2, 8)}`;
  doc.transact(() => {
    const m = new Y.Map();
    m.set("id", id);
    m.set("type", item.type);
    m.set("x", position.x);
    m.set("y", position.y);
    m.set("z", position.z);
    m.set("rotX", 0);
    m.set("rotY", item.rotY ?? 0);
    m.set("rotZ", 0);
    m.set("scaleX", item.scale);
    m.set("scaleY", item.scale);
    m.set("scaleZ", item.scale);
    m.set("material", item.material);
    m.set("color", cleanColor(item.color));
    m.set("placedBy", placedBy);
    m.set("placedAt", Date.now());
    m.set("prompt", item.label.slice(0, 60));
    doc.getMap("objects").set(id, m);
  });
  progress.use("place");
  return id;
}

/** A unit block (terrain-style) at a cell center. */
export function placeBlock(
  doc: Y.Doc,
  block: { id: string; name: string; color: string },
  position: { x: number; y: number; z: number },
  placedBy: string,
): string {
  return placeLibraryItem(doc, { type: "block", material: block.id, label: block.name, color: block.color, scale: 1 }, position, placedBy);
}

/** A basic shape (cube, sphere, cone, ring …) in any color and size. */
export function placeShape(
  doc: Y.Doc,
  shape: { id: string; name: string },
  opts: { color: string; size: number },
  position: { x: number; y: number; z: number },
  placedBy: string,
  rotY = 0,
): string {
  return placeLibraryItem(doc, { type: shape.id, material: "default", label: shape.name, color: opts.color, scale: opts.size, rotY }, position, placedBy);
}

/**
 * Move/rotate a placed object (grab, Phase 07). Clears any kick in flight.
 * `carry`: the carrier's id while it's held (refreshes the carry mark), null to set it down
 * (clears the mark). Undefined leaves the mark alone.
 */
export function moveObject(
  doc: Y.Doc,
  objectId: string,
  pos: { x: number; y: number; z: number },
  rotY: number,
  scale?: { x: number; y: number; z: number },
  carry?: string | null,
): void {
  const m = doc.getMap("objects").get(objectId) as Y.Map<unknown> | undefined;
  if (!m) return;
  doc.transact(() => {
    m.set("x", pos.x);
    m.set("y", pos.y);
    m.set("z", pos.z);
    m.set("rotY", rotY);
    if (scale) {
      m.set("scaleX", scale.x);
      m.set("scaleY", scale.y);
      m.set("scaleZ", scale.z);
    }
    if (m.has("kick")) m.delete("kick");
    if (carry) m.set("carry", { by: carry, t: serverNow() });
    else if (carry === null && m.has("carry")) m.delete("carry");
  });
}

/** Recolor a placed shape or block in the world CRDT. */
export function recolorObject(doc: Y.Doc, objectId: string, color: string): void {
  const m = doc.getMap("objects").get(objectId) as Y.Map<unknown> | undefined;
  if (!m) return;
  doc.transact(() => {
    m.set("color", cleanColor(color));
  });
}

/** Duplicate a placed object at the given position/rotation/scale (keeps the original held). */
export function duplicateObject(
  doc: Y.Doc,
  sourceId: string,
  pos: { x: number; y: number; z: number },
  rotY: number,
  scale: { x: number; y: number; z: number },
  placedBy: string,
): string | null {
  const src = doc.getMap("objects").get(sourceId) as Y.Map<unknown> | undefined;
  if (!src) return null;
  const id = `obj-${Math.random().toString(36).slice(2, 8)}`;
  doc.transact(() => {
    const m = new Y.Map();
    src.forEach((v, k) => {
      // A mind is one character (server-only); the copy gets the body and its life, not the persona.
      // `adult` is the server's own mark on an 18+ file: it puts the mark on the copy itself.
      if (k === "kick" || k === "carry" || k === "planKey" || k === "nudge" || k === "mind" || k === "adult") return;
      m.set(k, v);
    });
    m.set("id", id);
    m.set("x", pos.x);
    m.set("y", pos.y);
    m.set("z", pos.z);
    m.set("rotY", rotY);
    m.set("scaleX", scale.x);
    m.set("scaleY", scale.y);
    m.set("scaleZ", scale.z);
    if (placedBy) m.set("placedBy", placedBy);
    m.set("placedAt", Date.now());
    doc.getMap("objects").set(id, m);
  });
  return id;
}

/** Replace a placed model's file in place (redo an item): keeps where it stands and how it's turned. */
export function replaceModelAsset(doc: Y.Doc, objectId: string, asset: string, prompt: string): void {
  const m = doc.getMap("objects").get(objectId) as Y.Map<unknown> | undefined;
  if (!m) return;
  doc.transact(() => {
    m.set("asset", asset);
    m.set("prompt", prompt.slice(0, 600));
  });
}

/**
 * Life settings for a placed creation (Phase 07 Life & minds): still / alive / animated,
 * pace and roam radius. Free and local; the placer or world owners may change it.
 */
export function setObjectLife(doc: Y.Doc, id: string, life: import("@aweborn/shared/life").ObjectLife | null): void {
  const m = doc.getMap("objects").get(id) as Y.Map<unknown> | undefined;
  if (!m) return;
  doc.transact(() => {
    if (life) m.set("life", life);
    else m.delete("life");
  });
}

/** Animated → back to its still model (the rigged one stays in the library). */
export function restoreStillAsset(doc: Y.Doc, id: string): void {
  const m = doc.getMap("objects").get(id) as Y.Map<unknown> | undefined;
  const still = m?.get("stillAsset");
  if (!m || typeof still !== "string") return;
  doc.transact(() => {
    m.set("asset", still);
    m.delete("stillAsset");
    const life = m.get("life") as { mode?: string; gait?: string } | undefined;
    if (life?.mode === "animated") {
      const { gait: _gait, ...rest } = life;
      m.set("life", { ...rest, mode: "alive" });
    }
  });
}
