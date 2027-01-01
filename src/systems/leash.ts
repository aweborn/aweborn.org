/**
 * Beginner cradle (Rough Draft M3c; Phase 05, Alex 2026-10-14 option b).
 *
 * Until chapter 7 (Voyager), a soft leash keeps a new pilot near Origin: lots of
 * controls, and it's 3D, so cradle them in.
 *
 *   chapters 1–5   the Living Frontier
 *   chapter 6      max(1,500 u, Frontier + 500 u): the first supervised trip
 *                  into the Ghost dark (the ≥ 1,000 u Explorer flight)
 *   chapter 7      no leash (Voyager)
 *
 * Soft: past the edge, outward speed is bled off and the overshoot eases
 * back, so you feel a gentle turn, not a wall.
 *
 * A card or link (or a restored spot) can put a player far outside Origin's leash. They
 * are never yanked back from it: **the leash then holds them around that place instead**
 * (Phase 11, Alex 2026-12-31: "a first-timer's card should land them in that world and
 * they'll be leashed to that world"). Until that day the leash around Origin simply grew to
 * take the place in, which left a new pilot loose in everything between. The rule is in
 * `shared/leash.ts`; going to Origin (always possible: `goToOrigin`) puts them back on
 * Origin's leash.
 *
 * No progress yet (guests, outages, still loading) → no leash.
 */

import type { Vec3 } from '@aweborn/shared/crdt-schema'
import { VOYAGER_CHAPTER } from '@aweborn/shared/progress'
import { leashAt, PLACED_LEASH_RADIUS, type Leash } from '@aweborn/shared/leash'
import { useProgressStore } from '../stores/progressStore'
import { useUniverseStore } from '../stores/universeStore'
import { useChatStore } from '../stores/chatStore'

const MIN_RADIUS = 100
const EXPLORER_MIN = 1500
const EXPLORER_EXTRA = 500
// An overshoot eases back at 2.5/s, applied per sim step (shared/sim/dmath LEASH_EASE_PER_STEP).
const NOTICE_EVERY_MS = 20_000

/** Where the game last put the player (a card's world, a link, a restored spot). */
let placed: Vec3 | null = null
let lastNotice = 0
/** The answer last given, kept so the same leash is the same object (the sim and the wire compare by identity). */
let last: Leash | null = null
const NONE: { radius: null; center: null } = { radius: null, center: null }

/** Origin's leash radius right now, or null when there's none. */
export function leashRadius(): number | null {
  const v = useProgressStore.getState().view
  if (!v || v.chapter >= VOYAGER_CHAPTER) return null
  const frontier = useUniverseStore.getState().mana?.frontierRadius ?? MIN_RADIUS
  return v.chapter >= 6 ? Math.max(EXPLORER_MIN, frontier + EXPLORER_EXTRA) : Math.max(MIN_RADIUS, frontier)
}

/** The leash that holds a player at `pos` right now: its radius (null = none) and its centre (null = Origin). */
export function leashNow(pos: Vec3): Leash | typeof NONE {
  const origin = leashRadius()
  if (origin === null) return NONE
  const chapter = useProgressStore.getState().view?.chapter ?? 1
  // In chapter 6 the room around a place is as wide as Origin's own leash: the Explorer flight is not cut short
  const l = leashAt(pos, origin, placed, chapter >= 6 ? origin : PLACED_LEASH_RADIUS)
  if (last && last.radius === l.radius && last.center === l.center) return last
  last = l
  return l
}

/** The game placed the player here (link / card arrival, restored spot): never pull them back from it. */
export function grantLeashTo(p: { x: number; y: number; z: number }): void {
  placed = { x: p.x, y: p.y, z: p.z }
}

/**
 * The pull itself (bleed outward speed, ease the overshoot back) runs inside
 * the shared flight step (`shared/sim/flight.ts`, Phase 09 9A) with
 * `leashNow()` in its SimWorld. Call this when a step reports it pulled.
 */
export function noteLeashed(aroundAPlace: boolean): void {
  const now = Date.now()
  if (now - lastNotice > NOTICE_EVERY_MS) {
    lastNotice = now
    const ch = useProgressStore.getState().view?.chapter ?? 1
    useChatStore.getState().showNotice(
      ch >= 6
        ? 'This is as far as you go for now. Finish chapter 6 (Explorer) to fly without limits.'
        : aroundAPlace
          ? 'You’re held near the world you arrived at for now. Origin is always open: World Index → Go to Origin.'
          : 'The Frontier holds you for now. Chapter 6 (Explorer) lets you fly beyond it.',
    )
  }
}
