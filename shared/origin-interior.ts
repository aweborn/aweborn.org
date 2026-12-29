/**
 * Origin's inside (Phase 11, slice 1; decided 2026-12-27).
 *
 * Origin is an ordinary world record that players stand in. Four places in it are fixed,
 * so they are there from the first visit and nobody can carry them off: **the Mana Well**
 * (its level is the universal pool), **the Wellkeeper** beside it (he opens the giving
 * sheet; his lines are fixed text, never a model, because he speaks about money), **the
 * card portal** (it leads to the world of the last card tapped) and **the door** back out
 * to space. Everything else in the interior is built with the game's own tools by its
 * builders (shared/world-policy.ts → isClosedWorld).
 *
 * Coordinates are interior metres. A player arrives at (0, 0, 8) facing -z
 * (shared/sim/interior.ts → spawnInterior), so the well is straight ahead of them.
 *
 * Pure and shared, so the client draws and the tests check the same places.
 */

export type OriginFixtureId = "well" | "wellkeeper" | "cardPortal" | "door";

export interface OriginFixture {
  id: OriginFixtureId;
  x: number;
  z: number;
  /** How close (metres, on the ground) a player stands to use it. 0 = nothing to use. */
  reach: number;
}

/** Outer radius of the well's stone ring (m). */
export const WELL_RADIUS = 1.6;
/** Height of the well's rim above the ground (m). */
export const WELL_RIM_HEIGHT = 0.9;

export const ORIGIN_FIXTURES: Readonly<Record<OriginFixtureId, OriginFixture>> = Object.freeze({
  // Straight ahead of an arrival, in the middle of the world
  well: { id: "well", x: 0, z: 0, reach: 0 },
  // Beside the well, on the arrival's right, turned toward them. Near enough to the middle
  // that a portrait phone (about 15° to each side of straight ahead) shows him on arrival.
  wellkeeper: { id: "wellkeeper", x: 2.0, z: 1.4, reach: 2.6 },
  // Behind the well on the arrival's left, also inside a portrait phone's view, and far
  // enough from the Wellkeeper that the two reaches never overlap
  cardPortal: { id: "cardPortal", x: -3.0, z: -3.0, reach: 3.0 },
  // Behind the arrival: the way back out to space
  door: { id: "door", x: 0, z: 15, reach: 3.2 },
});

/**
 * The fixture a player at (x, z) would use right now: the nearest one whose reach
 * covers them, or null. The well itself has nothing to use.
 */
export function originFixtureAt(x: number, z: number): OriginFixture | null {
  let best: OriginFixture | null = null;
  let bestDist = Infinity;
  for (const f of Object.values(ORIGIN_FIXTURES)) {
    if (f.reach <= 0) continue;
    const d = Math.hypot(f.x - x, f.z - z);
    if (d <= f.reach && d < bestDist) {
      best = f;
      bestDist = d;
    }
  }
  return best;
}

/**
 * How full the well stands, 0…1, from the Universe doc's `mana` map. `level` is the
 * server's own "how full the pool feels" (shared/mana-level.ts), the same number the sky
 * is drawn from, so the well and the sky never disagree. No mana yet (not synced, an
 * older server): null, and the well is drawn without a level instead of looking empty.
 */
export function wellFill(mana: { level?: unknown } | null | undefined): number | null {
  const level = mana?.level;
  if (typeof level !== "number" || !Number.isFinite(level)) return null;
  return Math.min(1, Math.max(0, level));
}

/**
 * The well's level in words, by the same bands the sky and the music use
 * (shared/mana-level.ts → poolBand). Words, not a number: the level is "how full the
 * creative share feels", and a percentage beside a giving button would read as a target.
 */
export function wellWords(fill: number | null): string {
  if (fill === null) return "";
  if (fill < 0.05) return "The well is almost dry.";
  if (fill < 0.3) return "The well is running low.";
  if (fill < 0.8) return "The well is filling.";
  return "The well is full.";
}

/**
 * The Wellkeeper's lines. Fixed text (Phase 11, Q8): every sentence about money here
 * says what public/giving.html says, so change them together.
 */
export const WELLKEEPER_NAME = "The Wellkeeper";
export const WELLKEEPER_LINES: readonly string[] = Object.freeze([
  "I keep the Mana Well. Every gift to Aweborn becomes mana in it, and half of that is the creative energy everyone here makes things with.",
  "A gift buys nothing in the game: no mana of your own, no abilities, no levels. It fills the well for everyone.",
]);

/** What the card portal needs to know about the last card tapped. */
export interface LastCard {
  id: string;
  name: string;
  color: string;
  /** Unix ms of the tap. */
  at: number;
}

/**
 * A stored last card, read back from untrusted storage. Null unless it is a world
 * address with a name and a colour. Origin's own card is never the last card: the
 * portal stands inside Origin and would lead nowhere.
 */
export function parseLastCard(raw: unknown, isWorldId: (id: string) => boolean, originId: string): LastCard | null {
  if (!raw || typeof raw !== "object") return null;
  const { id, name, color, at } = raw as Record<string, unknown>;
  if (typeof id !== "string" || !isWorldId(id) || id === originId) return null;
  if (typeof name !== "string" || name.length === 0 || name.length > 80) return null;
  if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(color)) return null;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  return { id, name, color, at };
}
