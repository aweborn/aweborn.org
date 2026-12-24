/**
 * Aweborn — camera clipping (2026-12-23)
 *
 * Alex: "can you make the camera clip the distance to the nearest object if it happens to
 * be between the camera and the pill of the player? It's hard to look up sometimes because
 * the camera goes into the floor."
 *
 * The follow camera sits behind and above the player. When something solid (terrain, a
 * placed thing) is on the line from the player's eye to where the camera wants to be, the
 * camera stops just short of it, as third-person cameras do. Pure maths over the same boxes
 * the player collides with, so what blocks the body is what blocks the view.
 */

export interface ClipBox {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

/** How far in front of what it hit the camera stops (m): keeps the near plane out of the surface. */
export const CAMERA_CLIP_PAD = 0.35;
/** The camera never comes closer to the eye than this (m), however tight the space. */
export const CAMERA_MIN_DISTANCE = 0.5;

/**
 * How far along the segment eye → camera the camera may sit, as a fraction 0..1 of its length.
 * 1 = nothing in the way. A box the eye is already inside doesn't count (it can't be seen past
 * anyway, and it would pin the camera to the eye).
 */
export function cameraClipFraction(
  ex: number, ey: number, ez: number,
  cx: number, cy: number, cz: number,
  boxes: readonly ClipBox[],
  pad = CAMERA_CLIP_PAD,
  minDistance = CAMERA_MIN_DISTANCE,
): number {
  const dx = cx - ex, dy = cy - ey, dz = cz - ez;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-6) return 1;
  let hit = 1;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    // Slab test, entry fraction t0 and exit fraction t1 along the segment
    let t0 = 0, t1 = hit;
    if (Math.abs(dx) < 1e-9) { if (ex < b.minX || ex > b.maxX) continue; }
    else {
      let a = (b.minX - ex) / dx, c = (b.maxX - ex) / dx;
      if (a > c) { const s = a; a = c; c = s; }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) continue;
    }
    if (Math.abs(dy) < 1e-9) { if (ey < b.minY || ey > b.maxY) continue; }
    else {
      let a = (b.minY - ey) / dy, c = (b.maxY - ey) / dy;
      if (a > c) { const s = a; a = c; c = s; }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-9) { if (ez < b.minZ || ez > b.maxZ) continue; }
    else {
      let a = (b.minZ - ez) / dz, c = (b.maxZ - ez) / dz;
      if (a > c) { const s = a; a = c; c = s; }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) continue;
    }
    if (t0 <= 0) continue; // the eye is inside this box
    if (t0 < hit) hit = t0;
  }
  if (hit >= 1) return 1;
  const d = Math.max(Math.min(minDistance, len), hit * len - pad);
  return d / len;
}
