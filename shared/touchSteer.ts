/**
 * Steering a star by touch: the STEER stick and a drag on open space are tuned
 * together here, so a player who learns one doesn't have to relearn the other
 * (playtest 2026-12-21, Alex: "the sensitivity of dragging the screen to steer
 * versus the joystick needs to be very similar").
 *
 * They are different kinds of control. A drag is an amount: so many radians of
 * turn for the distance the finger travels, measured in stick radii so that it
 * scales with the stick on every screen size. The stick is a speed: how fast the star
 * turns while the thumb is held off-centre. So "the same" needs a rule:
 *
 *   Move the thumb N px and hold it there for MATCH_HOLD_S on the stick, or
 *   drag N px on the screen: the star turns about the same amount, for N from
 *   a third of the stick's radius out to its rim. "About" = within
 *   MATCH_FACTOR either way. They meet at around half deflection.
 *
 * `shared/touchSteer.test.ts` holds the numbers to that rule for every stick size.
 * The values are a first setting, chosen by arithmetic; nobody has felt them
 * on a phone yet. Change them here and the test says whether the two still match.
 */

/**
 * Space: radians of turn for one stick radius of finger travel on open space.
 * On a 375 px wide phone the stick's radius is 60 px, so this is 0.009 rad per px
 * (it was a fixed 0.0045 until 2026-12-21) and a drag across the screen is about half a turn.
 */
export const SPACE_LOOK_RAD_PER_RADIUS = 0.54
/** Space: the stick's turn speed at the rim, as a fraction of the sim's turn rate. */
export const SPACE_STICK_MAX = 0.7
/** Space: the stick's response curve (>1 = small moves turn slowly). */
export const SPACE_STICK_EXPONENT = 1.5
/** The rule's hold time (s): about how long a first-time player rests on the stick per nudge. */
export const MATCH_HOLD_S = 0.5
/** The rule's tolerance: stick turn / drag turn stays between 1/MATCH_FACTOR and MATCH_FACTOR. */
export const MATCH_FACTOR = 1.7

/** The stick's output (0..SPACE_STICK_MAX of the sim's turn rate) for a thumb `frac` of the radius off-centre. */
export function spaceStickRate(frac: number, deadzone: number): number {
  const mag = Math.min(1, Math.abs(frac))
  if (mag <= deadzone) return 0
  const t = (mag - deadzone) / (1 - deadzone)
  return Math.sign(frac) * Math.pow(t, SPACE_STICK_EXPONENT) * SPACE_STICK_MAX
}

/** Radians turned by holding the stick `px` off-centre for `seconds` (stick radius `radius` px). */
export function stickTurn(px: number, radius: number, seconds: number, deadzone: number, simTurnRate: number): number {
  return spaceStickRate(px / radius, deadzone) * simTurnRate * seconds
}

/** Radians turned by dragging `px` on open space, on a screen whose stick radius is `radius` px. */
export function dragTurn(px: number, radius: number): number {
  return (px * SPACE_LOOK_RAD_PER_RADIUS) / radius
}
