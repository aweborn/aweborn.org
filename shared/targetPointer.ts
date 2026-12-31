/**
 * The pointer to the locked world (playtest 2026-12-21, item 6: "People can't find a world
 * without being told to keep looking"). A proposal on a branch: phases/PLAYTEST.md.
 *
 * Two small rules, kept here so they can be tested without a browser:
 *
 *  1. Where the arrow sits. When the locked world is off screen (or behind the player) an
 *     arrow sits on the edge of a box inside the screen, on the side to turn toward. The
 *     box leaves room for the HUD (radar and chips above, stick and THRUST below).
 *  2. What a newcomer's lock picks. Auto-lock takes the nearest thing, which at the start
 *     is Origin: the object the player is already next to. Until a player has visited a
 *     world, the lock skips Origin for the nearest world they can enter and reach: not
 *     an 18+ world behind a closed door, not a world outside the beginner cradle.
 */

/** The target counts as on screen inside this margin (percent of the screen, each side). */
export const ON_SCREEN_MARGIN = 6;

/** Is a projected point (percent of the screen, in front of the camera) in plain view? */
export function onScreen(xPct: number, yPct: number, inFront: boolean): boolean {
  return (
    inFront &&
    xPct >= ON_SCREEN_MARGIN && xPct <= 100 - ON_SCREEN_MARGIN &&
    yPct >= ON_SCREEN_MARGIN && yPct <= 100 - ON_SCREEN_MARGIN
  );
}

/**
 * The way to turn, as a screen angle in radians (0 = right, π/2 = down), from the
 * target's position in the camera's own frame (x right, y up, z toward the viewer).
 * Works for a target behind the camera too: left of the player stays left.
 * Dead ahead or dead behind has no side, so it says "right" rather than nothing.
 */
export function pointerAngle(camX: number, camY: number): number {
  if (Math.abs(camX) < 1e-6 && Math.abs(camY) < 1e-6) return 0;
  return Math.atan2(-camY, camX);
}

/** How far the turned arrow reaches from its centre, in CSS px (half the diagonal of 28 px). */
export const POINTER_REACH = 20;

export interface PointerBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The box the arrow runs along, in CSS px: the open band of sky that the HUD leaves free,
 * with room under the arrow for its label (about 45 px). Measured against the HUD on
 * 2026-12-23; `scripts/verify/rig/check-world-pointer.mjs` holds it at four screen sizes.
 *
 *  - Portrait phone: below the radar, the target chip and the controls guide (to about
 *    276 px); above the DRIVE chip, which starts 306 px from the bottom.
 *  - Landscape phone: between the radar and stick on the left and the buttons on the
 *    right; below the target chip and the controls guide (to about 172 px), above the
 *    dock. A thin band.
 *  - Desktop: inside the corner panels (radar bottom-left, keys bottom-right) and below
 *    the controls guide (top centre, to about 213 px).
 *
 * The arrow is 28 px and turns, so it reaches up to 20 px from its centre in any
 * direction (`POINTER_REACH`); the top of each band leaves that much under the guide.
 *
 * A window too small for those margins gets a small box round its centre instead of
 * an inside-out one.
 */
export function pointerBox(width: number, height: number, touch: boolean): PointerBox {
  const m = !touch
    ? { side: 212, top: 240, bottom: 240 }
    : height < 500
      ? { side: 206, top: 200, bottom: 132 }
      : { side: 36, top: 304, bottom: 364 };
  const cx = width / 2;
  const cy = (m.top + height - m.bottom) / 2;
  return {
    left: Math.min(m.side, cx - 40),
    right: Math.max(width - m.side, cx + 40),
    top: Math.min(m.top, cy - 30),
    bottom: Math.max(height - m.bottom, cy + 30),
  };
}

/** Where a ray from the box's centre at `angle` meets the box's edge (CSS px). */
export function pointerSpot(angle: number, box: PointerBox): { x: number; y: number } {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const hw = Math.max(1, (box.right - box.left) / 2);
  const hh = Math.max(1, (box.bottom - box.top) / 2);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const t = Math.min(
    Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Infinity,
    Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Infinity,
  );
  return { x: cx + dx * t, y: cy + dy * t };
}

/**
 * Can a newcomer get into this world? Not when it is an 18+ world and their 18+ door is
 * shut (entering is refused), and not when its centre lies outside the beginner cradle
 * (`cradleRadius` from the centre of the leash that holds them, which is Origin or the world
 * their card opened, `shared/leash.ts`; null = no cradle), where the pull would turn them back.
 */
export function newcomerCanGo(
  world: { adult: boolean; distanceFromLeash: number },
  doorOpen: boolean,
  cradleRadius: number | null,
): boolean {
  if (world.adult && !doorOpen) return false;
  if (cradleRadius != null && world.distanceFromLeash > cradleRadius) return false;
  return true;
}

/**
 * Which candidate auto-lock takes. `candidates` are sorted nearest first. A newcomer
 * gets the nearest one that isn't Origin and that `canGo` allows; when there is none,
 * the nearest of all, as for everyone else (at the start that is Origin).
 */
export function autoLockPick<T extends { world: { id: string } }>(
  candidates: readonly T[],
  originId: string,
  newcomer: boolean,
  canGo: (candidate: T) => boolean = () => true,
): T | null {
  if (candidates.length === 0) return null;
  if (newcomer) {
    const other = candidates.find((c) => c.world.id !== originId && canGo(c));
    if (other) return other;
  }
  return candidates[0];
}
