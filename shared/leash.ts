/**
 * Where the beginner leash is centred (Phase 11, Alex 2026-12-31).
 *
 * Until chapter 7 (Voyager), a soft leash keeps a new pilot near Origin (`src/systems/leash.ts`). A card may
 * open a world far outside it. Alex: "a first-timer's card should land them in that world and
 * they'll be leashed to that world." So the leash has a centre: Origin, or the place the game
 * last put the player (a card's world, a restored spot) when that place lies beyond Origin's
 * leash.
 *
 * The rule: inside Origin's leash it is Origin's; outside it, it is whichever of the two
 * (Origin's, or the room around the place the game put you) the player is in or nearest the
 * edge of. So going to Origin (which is always possible) puts a player back on Origin's leash
 * with nothing to reset, a world inside the Frontier changes nothing, and a slip past
 * Origin's edge is eased back to Origin, never across the universe to a card's world.
 *
 * Pure: the app asks every frame, the flight step applies it, the server replays it with the
 * centre the bundle carries (`shared/sim/wire.ts`).
 */
import { ORIGIN_POSITION, type Vec3 } from "./crdt-schema.js";

/** Room around a place the game put a player in chapters 1 to 5: enough to leave the world, fly and come back. */
export const PLACED_LEASH_RADIUS = 150;

export interface Leash {
  radius: number;
  /** Null = Origin. */
  center: Vec3 | null;
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * The leash that holds a player at `pos`.
 * `originRadius`: Origin's leash for their chapter. `placed`: where the game last put them
 * (null if nowhere yet). `placedRadius`: the room they get around that place.
 */
export function leashAt(pos: Vec3, originRadius: number, placed: Vec3 | null, placedRadius: number): Leash {
  const origin: Leash = { radius: originRadius, center: null };
  if (!placed) return origin;
  // Inside Origin's leash it is Origin's (also where the two overlap: the wider one)
  const pastOrigin = dist(pos, ORIGIN_POSITION) - originRadius;
  if (pastOrigin <= 0) return origin;
  // Outside it: in the place's room, or nearer its edge than Origin's, the place holds them
  const pastPlace = dist(pos, placed) - placedRadius;
  return pastPlace < pastOrigin ? { radius: placedRadius, center: placed } : origin;
}
