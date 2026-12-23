/**
 * The World Index through the 18+ door (Alex, 2026-12-23):
 *
 *   "can you make 18+ worlds in the world index show their name for an 18+ user
 *    in their world index? I don't think that needs to be obscured for users who
 *    enable the 18+. For anyone else, it shouldn't appear in the world index at
 *    all. The veiled nature obscures it from their vision and their index."
 *
 * With *Show 18+* on, an 18+ world's card carries its real name. With it off,
 * the card isn't in the index at all: not listed, not counted. The entry itself
 * is kept (on the device and on the server), so it is back the moment the
 * switch is turned on again.
 *
 * One rule for the server (`GET /api/player/me`) and the game.
 */
import { ADULT_WORLD_NAME, type WorldIndexEntry } from "./crdt-schema.js";

/** Is this card an 18+ world's? Its tier says so; cards saved before the tier was kept carry the stand-in name. */
export function isAdultIndexEntry(e: WorldIndexEntry, liveTier?: string): boolean {
  return liveTier === "adult" || e.world?.tier === "adult" || e.world?.name === ADULT_WORLD_NAME;
}

/**
 * `entries` as a player may see them. `show`: is *Show 18+* on. `names`: 18+
 * worlds' real names by id (only ever held behind the door). `tierOf`: a
 * world's tier as the universe has it now, if it is in view.
 * Returns the same map when nothing in it is 18+.
 */
export function indexThroughDoor(
  entries: Map<string, WorldIndexEntry>, show: boolean, names: Readonly<Record<string, string>>, tierOf: (worldId: string) => string | undefined = () => undefined,
): Map<string, WorldIndexEntry> {
  let out: Map<string, WorldIndexEntry> | null = null;
  for (const [id, e] of entries) {
    if (!isAdultIndexEntry(e, tierOf(id))) continue;
    out ??= new Map(entries);
    const name = names[id];
    if (!show) out.delete(id);
    else if (name && e.world && e.world.name !== name) out.set(id, { ...e, world: { ...e.world, name } });
  }
  return out ?? entries;
}
