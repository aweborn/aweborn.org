/**
 * The welcome (Alex, 2027-01-01): "We could freeze the first draw and have the navigation sit on
 * top of the page … in the same style as the game, but a way to present 'clear navigation' and
 * calls to actions and updates." aweborn.org still lands directly in the game: the loading screen
 * does not fade by itself for these visitors; it turns see-through over the drawn scene and
 * offers Play. Any touch, click or key is Play, so nobody takes a step they would not have taken.
 *
 * Who gets it: a first visit on this browser, and any device with no graphics chip (there the
 * scene is not started until that first input: lib/gpu.ts, App.tsx → `sceneHeld`). Who does not: an
 * arrival by a card or any other link into the game (/w/…, /j, /link), a returning player, and a
 * tab that has been through it once (a reload goes straight in).
 *
 * Note: docs/research/2027-01-load-speed.
 */
import { parseTeleportLink } from '@aweborn/shared/crdt-schema'
import { gpu } from './gpu'

const SEEN_KEY = 'aweborn.welcome'
const VISIT_KEY = 'aweborn.visits' // kept by lib/sessionTelemetry.ts; read here before it counts this visit

function decide(): boolean {
  if (typeof window === 'undefined' || !gpu.webgl) return false
  const path = window.location.pathname
  if (parseTeleportLink(path) !== null || /^\/(j|link)\/?$/.test(path)) return false
  try {
    if (sessionStorage.getItem(SEEN_KEY)) return false
    if (gpu.software) return true
    return !(Number(localStorage.getItem(VISIT_KEY)) > 0)
  } catch {
    return true // storage blocked: every visit looks like the first
  }
}

/** Decided once, as the page loads (before the session record counts this visit). */
export const welcomeWanted = decide()

/** The scene is not started until the welcome is answered: devices with no graphics chip only (App.tsx → sceneHeld). */
export const sceneStartsStill = welcomeWanted && gpu.software

export function welcomeAnswered(): void {
  try { sessionStorage.setItem(SEEN_KEY, '1') } catch { /* storage blocked */ }
}
