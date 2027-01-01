/**
 * Where a player starts when they open the game with no card (Phase 11, Alex 2026-12-31:
 * "where they left off"). Someone with a place to return to starts there, also when the
 * required set is not done; Firstlight is for Origin's card and for someone with nowhere
 * to return to.
 *
 * The game saves a place within a second or two of the first page load, before a
 * first-timer has been anywhere. That place is the point every new star is made at, out
 * in space, and it is not somewhere they left off: a first visit cut short (a tab closed
 * while the village was still loading) must still start in Firstlight the next time.
 */

/** Where a new star is made (src/systems/FlightController.ts). */
export const FRESH_START = { x: 0, y: 2, z: 60 } as const;

export interface SavedPlace {
  /** The player was inside a world. */
  inWorld: boolean;
  /** Where their star was, in space. */
  at: { x: number; y: number; z: number };
}

/** Did the player go somewhere, or is this only where the game first put them? */
export function wentSomewhere(place: SavedPlace | null): boolean {
  if (!place) return false;
  if (place.inWorld) return true;
  return Math.hypot(place.at.x - FRESH_START.x, place.at.y - FRESH_START.y, place.at.z - FRESH_START.z) > 1;
}
