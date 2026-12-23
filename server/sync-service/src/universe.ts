/**
 * Aweborn — Universe CRDT Manager
 *
 * Manages the Universe Y.Doc — the "star map" that holds metadata for
 * every world in the game. This is Layer 1 of the two-layer CRDT
 * architecture described in ROADMAP.md.
 *
 * The Universe doc is always in memory while the server is running.
 */

import * as Y from "yjs";
import { coCreatorsField } from "../../../shared/world-policy.js";
import type {
  WorldEntry,
  Vec3,
} from "../../../shared/crdt-schema.js";
import {
  positionToSector,
  sectorKey,
  ORIGIN_WORLD_ENTRY,
  worldSoundFields,
  worldTierField,
  worldLookField,
} from "../../../shared/crdt-schema.js";
import { worldLookOf } from "../../../shared/world-look.js";
import { cardArtField } from "../../../shared/card-painting.js";
import { loadDoc, saveDoc } from "./persistence.js";

const UNIVERSE_DOC_ID = "__universe__";

/**
 * Initialize (or restore) the Universe Y.Doc.
 * Loads from SQLite if a saved state exists.
 */
export function initUniverseDoc(): Y.Doc {
  const doc = new Y.Doc();
  const saved = loadDoc(UNIVERSE_DOC_ID);
  if (saved) {
    Y.applyUpdate(doc, saved);
    console.log("[universe] restored universe doc from database");
  } else {
    // The `mana` map is written by the ledger (mana.ts) right after boot.
    console.log("[universe] created new universe doc");
  }

  ensureOriginWorld(doc);
  return doc;
}

/**
 * Make sure Origin (the Aweborn Portal) exists as a real world entry.
 * Idempotent: runs on every boot, only writes if it's missing. Its ID is
 * printed on cards, so it is never moved, renamed, or removed.
 */
export function ensureOriginWorld(doc: Y.Doc): void {
  if (doc.getMap("worlds").has(ORIGIN_WORLD_ENTRY.id)) return;
  addWorldToUniverse(doc, {
    ...ORIGIN_WORLD_ENTRY,
    intendedPosition: { ...ORIGIN_WORLD_ENTRY.intendedPosition },
    resolvedPosition: { ...ORIGIN_WORLD_ENTRY.resolvedPosition },
  });
}

/**
 * Save the Universe doc to SQLite.
 */
export function flushUniverseDoc(doc: Y.Doc): void {
  const state = Y.encodeStateAsUpdate(doc);
  saveDoc(UNIVERSE_DOC_ID, state, "universe");
}

/**
 * Add a new world entry to the Universe CRDT.
 * Called when a player creates a world.
 */
export function addWorldToUniverse(doc: Y.Doc, entry: WorldEntry): void {
  const worlds = doc.getMap("worlds");
  doc.transact(() => {
    const worldMap = new Y.Map();
    // Set all fields on the nested map
    for (const [key, value] of Object.entries(entry)) {
      if (value === undefined) continue;
      if (typeof value === "object" && value !== null) {
        // Vec3 fields — flatten into the map
        const obj = value as Record<string, number>;
        for (const [subKey, subValue] of Object.entries(obj)) {
          worldMap.set(`${key}.${subKey}`, subValue);
        }
      } else {
        worldMap.set(key, value);
      }
    }
    worlds.set(entry.id, worldMap);
  });
  console.log(`[universe] added world "${entry.name}" (${entry.id}) to sector ${entry.sector}`);
}

/**
 * Read a world entry from the Universe CRDT.
 */
export function getWorldEntry(doc: Y.Doc, worldId: string): WorldEntry | null {
  const worlds = doc.getMap("worlds");
  const worldMap = worlds.get(worldId) as Y.Map<unknown> | undefined;
  if (!worldMap) return null;
  return ymapToWorldEntry(worldMap);
}

/**
 * Get all world entries from the Universe CRDT.
 */
export function getAllWorldEntries(doc: Y.Doc): WorldEntry[] {
  const worlds = doc.getMap("worlds");
  const entries: WorldEntry[] = [];
  worlds.forEach((value) => {
    const worldMap = value as Y.Map<unknown>;
    entries.push(ymapToWorldEntry(worldMap));
  });
  return entries;
}

/**
 * Get worlds in a specific sector.
 */
export function getWorldsBySector(doc: Y.Doc, sector: string): WorldEntry[] {
  return getAllWorldEntries(doc).filter((w) => w.sector === sector);
}

/**
 * Update the resolved position for a world (server-authoritative).
 */
export function updateResolvedPosition(
  doc: Y.Doc,
  worldId: string,
  resolvedPosition: Vec3
): void {
  const worlds = doc.getMap("worlds");
  const worldMap = worlds.get(worldId) as Y.Map<unknown> | undefined;
  if (!worldMap) return;

  const newSector = sectorKey(positionToSector(resolvedPosition));

  doc.transact(() => {
    worldMap.set("resolvedPosition.x", resolvedPosition.x);
    worldMap.set("resolvedPosition.y", resolvedPosition.y);
    worldMap.set("resolvedPosition.z", resolvedPosition.z);
    worldMap.set("resolvedAt", Date.now());
    worldMap.set("sector", newSector);
  });
}

/**
 * Update the ephemeral player count for a world.
 */
export function updatePlayerCount(doc: Y.Doc, worldId: string, count: number): void {
  const worlds = doc.getMap("worlds");
  const worldMap = worlds.get(worldId) as Y.Map<unknown> | undefined;
  if (!worldMap) return;

  doc.transact(() => {
    worldMap.set("playerCount", count);
    worldMap.set("lastActive", Date.now());
  });
}

// ── World sound mirror (2026-11-03) ─────────────────────────────────

const SOUND_KEYS = ["music", "ambientSound"] as const;

/** Does a world's universe entry disagree with its own meta about its music / ambient sound? */
export function worldSoundDiffers(entry: Y.Map<unknown>, meta: Y.Map<unknown>): boolean {
  const want = worldSoundFields(meta.get("music"), meta.get("ambientSound"));
  return SOUND_KEYS.some((k) => entry.get(k) !== want[k]);
}

/** Copy the world's music / ambient sound (well-formed file names only) from its meta to its universe entry. */
export function copyWorldSound(entry: Y.Map<unknown>, meta: Y.Map<unknown>): void {
  const want = worldSoundFields(meta.get("music"), meta.get("ambientSound"));
  for (const k of SOUND_KEYS) {
    if (want[k]) entry.set(k, want[k]);
    else if (entry.has(k)) entry.delete(k);
  }
}

// ── World look mirror (2026-12-23) ──────────────────────────────────

/** The look to mirror for a world's doc: null for an unshaped world. */
export function lookOfDoc(doc: Y.Doc): string | null {
  const terrain = doc.getMap("terrain");
  return worldLookOf(terrain.get("voxel"), terrain.get("sky"), doc.getMap("objects").size);
}

/** Set (or clear) a universe entry's `look`. False when it already says that. */
export function copyWorldLook(entry: Y.Map<unknown>, look: string | null): boolean {
  if ((entry.get("look") ?? null) === look) return false;
  if (look) entry.set("look", look);
  else entry.delete("look");
  return true;
}

// Mana state: see ManaLedger.state() in mana.ts (server-authoritative).

// ── Internal helpers ─────────────────────────────────────────────────

/**
 * Convert a Y.Map (flat key structure with dotted Vec3 keys) back to a WorldEntry.
 */
function ymapToWorldEntry(m: Y.Map<unknown>): WorldEntry {
  const parentWorldId = m.get("parentWorldId") as string | undefined;
  const allowPortals = m.get("allowPortals") as boolean | undefined;
  return {
    id: m.get("id") as string,
    name: m.get("name") as string,
    creator: m.get("creator") as string,
    intendedPosition: {
      x: m.get("intendedPosition.x") as number,
      y: m.get("intendedPosition.y") as number,
      z: m.get("intendedPosition.z") as number,
    },
    resolvedPosition: {
      x: m.get("resolvedPosition.x") as number,
      y: m.get("resolvedPosition.y") as number,
      z: m.get("resolvedPosition.z") as number,
    },
    resolvedAt: m.get("resolvedAt") as number,
    color: m.get("color") as string,
    sector: m.get("sector") as string,
    solidified: m.get("solidified") as boolean,
    solidifiedAt: m.get("solidifiedAt") as number,
    playerCount: m.get("playerCount") as number,
    lastActive: m.get("lastActive") as number,
    createdAt: m.get("createdAt") as number,
    ...(parentWorldId ? { parentWorldId } : {}),
    ...(allowPortals !== undefined ? { allowPortals } : {}),
    ...coCreatorsField(m.get("coCreators")),
    ...worldSoundFields(m.get("music"), m.get("ambientSound")),
    ...worldTierField(m.get("tier")),
    ...worldLookField(m.get("look")),
    ...cardArtField(m.get("cardArt")),
  };
}
