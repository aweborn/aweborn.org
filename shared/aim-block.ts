/**
 * A block goes on what the player looks at (playtest 2027-01-01: "blocks should snap to whatever
 * block i'm looking at, rather than snapping to the bottom of whatever column i'm looking at. like in
 * minecraft ... it will make building and placing blocks a lot easier").
 *
 * With Snap on, the line of sight is followed from the player's eye, cell by cell. The first filled
 * cell it meets (the ground, or a block already placed) is what the player looks at, and the new
 * block goes in the empty cell the line was in just before: against the face that was hit. So a
 * block can be set on top of a stack, on the side of a wall, or out over nothing from an edge
 * (walls, overhangs, bridges). Nothing is checked for support: a block stays where it is put.
 *
 * Pure, so the app's placing and its see-through preview agree, and so it can be tested here.
 * The grid is the one blocks have always used (library.ts → snapToCell): cells one metre on a
 * side, centred on x.5 across a world an even number of cells wide, on whole numbers across an
 * odd one; in height every cell runs from a whole number up to the next.
 */

/**
 * How far from the eye the line of sight is followed, in metres. Beyond it the old rule places the block.
 * 4.5 m, so that a player who looks level across flat ground keeps the old rule at every zoom: the camera
 * looks down over the player's head, and zoomed right in (3 m) its line meets flat ground 4.9 m from the eye.
 */
export const AIM_REACH_M = 4.5;

export interface AimedCell {
  /** Centre of the empty cell the new block goes in. */
  x: number;
  y: number;
  z: number;
  /** Centre of the filled cell that was looked at. */
  hit: { x: number; y: number; z: number };
}

/**
 * The empty cell against the first filled cell along a line of sight, or null when the line meets
 * nothing within `reach` (or starts inside something filled).
 *
 * `filled(x, y, z)` is asked about one cell at a time, by its centre.
 */
export function aimedCell(
  eye: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  worldSize: readonly [number, number],
  filled: (x: number, y: number, z: number) => boolean,
  reach = AIM_REACH_M,
): AimedCell | null {
  const len = Math.hypot(dir.x, dir.y, dir.z);
  if (!(len > 1e-9) || ![eye.x, eye.y, eye.z].every(Number.isFinite)) return null;
  const d = [dir.x / len, dir.y / len, dir.z / len];
  // In grid space a cell is [i, i + 1) on every axis
  const off = [worldSize[0] / 2, 0, worldSize[1] / 2];
  const p = [eye.x + off[0], eye.y, eye.z + off[2]];
  const cell = [Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])];
  const centre = (c: number[]) => ({ x: c[0] - off[0] + 0.5, y: c[1] + 0.5, z: c[2] - off[2] + 0.5 });
  const isFilled = (c: number[]) => { const at = centre(c); return filled(at.x, at.y, at.z); };
  if (isFilled(cell)) return null;

  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0));
  // Distance along the line to the next cell wall on each axis, and between walls
  const tDelta = d.map((v) => (v !== 0 ? Math.abs(1 / v) : Infinity));
  const tMax = d.map((v, a) => (v > 0 ? (cell[a] + 1 - p[a]) / v : v < 0 ? (cell[a] - p[a]) / v : Infinity));

  for (let i = 0; i < 64; i++) {
    const a = tMax[0] <= tMax[1] && tMax[0] <= tMax[2] ? 0 : tMax[1] <= tMax[2] ? 1 : 2;
    if (tMax[a] > reach) return null;
    const before = [cell[0], cell[1], cell[2]];
    cell[a] += step[a];
    tMax[a] += tDelta[a];
    if (isFilled(cell)) return { ...centre(before), hit: centre(cell) };
  }
  return null;
}

/** Would a block in the cell centred here overlap a body standing with its feet at `feet`? */
export function cellHoldsBody(
  cellCentre: { x: number; y: number; z: number },
  feet: { x: number; y: number; z: number },
  radius: number,
  height: number,
): boolean {
  return (
    Math.abs(cellCentre.x - feet.x) < 0.5 + radius &&
    Math.abs(cellCentre.z - feet.z) < 0.5 + radius &&
    cellCentre.y + 0.5 > feet.y + 0.01 &&
    cellCentre.y - 0.5 < feet.y + height
  );
}
