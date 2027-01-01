/**
 * Firstlight's engine (Phase 11, slice 3): keeps the tutorial's step current and lands a player
 * who has not finished the required set in the village, when they open Origin's card or the
 * game with no card. Any other card opens its own world (Q1 taken back, Alex 2026-12-31).
 *
 * The step comes from the ladder (`progressStore` → `learned`) and from where the player
 * stands (`shared/firstlight.ts` → `tutorialStep`). With no progress to read (no session, an
 * outage) there is no tutorial and nothing is hidden or moved: the game is as it was.
 */
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { controlsShown, landing, plotFor, stepNumber, tutorialStep, type TutorialStep, type Where } from '@aweborn/shared/firstlight'
import { standBefore, type Teacher } from '@aweborn/shared/teachers'
import { useProgressStore } from '../stores/progressStore'
import type { ProgressView } from '@aweborn/shared/progress'
import { useTutorialStore } from '../stores/tutorialStore'
import { useOriginStore } from '../stores/originStore'
import { useUniverseStore } from '../stores/universeStore'
import { getPlayerSnapshot, playerReady } from '../lib/player'
import { noteTutorial } from '../lib/sessionTelemetry'
import { interiorController } from './InteriorController'

/** How often the step is looked at again (it follows the ladder and where the player stands). */
const TICK_MS = 300
/** How long a landing waits for the ladder before deciding there is no tutorial to land in. */
const LADDER_WAIT_MS = 6000

function where(): Where {
  const world = useUniverseStore.getState().activeWorldId
  if (world === null) return { in: 'space' }
  if (world !== ORIGIN_WORLD_ID) return { in: 'world' }
  return { in: 'origin', x: interiorController.state.x, z: interiorController.state.z }
}

/** The step right now; null when the required set is done or there is no ladder to read. */
export function currentStep(): TutorialStep | null {
  const view = useProgressStore.getState().view
  if (!view || view.requiredDone) return null
  return tutorialStep(view.stats.learned, where())
}

/** Has this page put the player in Firstlight (or found there was no need)? Once is enough: after that, where they go is theirs. */
let landed = false
let onLanded: () => void = () => {}
/** TeleportSystem's part of a landing (the saved place stands down, the notice): set by it, so this file need not import it. */
export function setLandedHook(fn: () => void): void { onLanded = fn }
/**
 * The start put the player back where they left off (TeleportSystem → handleBootLink): nothing lands them
 * in Firstlight on this page, also not a ladder that answers late. The tutorial's card still says the step
 * and offers the way there.
 */
export function stayPut(): void { landed = true }
/** TeleportSystem's answer for a late start: did it put the player back where they left off instead? */
let returnInstead: () => Promise<boolean> = async () => false
export function setReturnHook(fn: () => Promise<boolean>): void { returnInstead = fn }
/** A ladder that answers after the start has decided still lands the player, for this long after the page opened. */
const LATE_LANDING_MS = 120_000

function tick(): void {
  const step = currentStep()
  const store = useTutorialStore.getState()
  // The last step just fell away: the tutorial ended here, in this page (the card says so once; TutorialCard.tsx)
  if (store.step === 'fly' && step === null && useProgressStore.getState().view?.requiredDone) store.setFinished(true)
  store.setStep(step)
  const me = getPlayerSnapshot()
  store.setPlot(me && !me.isGuest ? plotFor(me.playerId) : null)
  // What the touch layer shows (index.css reads these): one control at a time (Q11)
  const root = document.documentElement
  const inOrigin = useUniverseStore.getState().activeWorldId === ORIGIN_WORLD_ID
  root.dataset.tutorial = step ?? ''
  // Beside the card portal the use button is there at any step: the portal is open to a first-timer
  // (2026-12-31) and is their way back to the world they tapped
  const atPortal = useOriginStore.getState().near === 'cardPortal'
  root.dataset.tutorialControls = step && inOrigin ? [...controlsShown(step), ...(atPortal ? ['use'] : [])].join(' ') : ''
  const view = useProgressStore.getState().view
  if (view) noteTutorial(stepNumber(step))
  if (view?.requiredDone && me && !me.isGuest) rememberDone(me.playerId)
  // The ladder came too late for the start to wait for it (a slow phone, a slow network): land them now, once.
  // Also when they are already inside Origin: Origin's card, opened by a browser that has been here before, had
  // put them at the well by then, with "Walk to the light" on screen and no light near (found 2026-12-31)
  if (!landed && step && landing(step) && performance.now() < LATE_LANDING_MS) {
    landed = true
    void returnInstead().then((returned) => { if (!returned) void landInFirstlight() })
  }
  // (Out of the door with flying left to do, the newcomer's pointer picks the nearest world they can reach.
  // Until 2026-12-31 it was locked on the world of the card they came with; a card now opens that world itself.)
}

let started = false
/** Start following the tutorial. Idempotent; runs for the page's life. */
export function startFirstlight(): void {
  if (started) return
  started = true
  tick()
  setInterval(tick, TICK_MS)
  useProgressStore.subscribe(tick)
  useUniverseStore.subscribe((s, prev) => { if (s.activeWorldId !== prev.activeWorldId) tick() })
  useOriginStore.subscribe((s, prev) => { if (s.near !== prev.near) tick() })
}

/**
 * Remembered in this browser once the required set is done, so a returning player's card
 * opens without waiting for the ladder to be read (a card tap must stay instant).
 */
const DONE_KEY = 'aweborn.firstlight.done'
function knownDone(playerId: string): boolean {
  try { return localStorage.getItem(DONE_KEY) === playerId } catch { return false }
}
function rememberDone(playerId: string): void {
  try { if (localStorage.getItem(DONE_KEY) !== playerId) localStorage.setItem(DONE_KEY, playerId) } catch { /* private mode */ }
}

/** The ladder's answer, once it has been read: is the required set done? Null if it does not come (no session, an outage). */
async function ladder(): Promise<{ done: true } | { done: false; learned: ProgressView['stats']['learned'] } | null> {
  // Sign-in has its own limit (lib/player.ts, 5 s, then a guest); the ladder gets its wait after that
  const p = await playerReady
  if (p.isGuest) return null
  if (knownDone(p.playerId)) return { done: true }
  const deadline = Date.now() + LADDER_WAIT_MS
  while (Date.now() < deadline) {
    const view = useProgressStore.getState().view
    if (view) return view.requiredDone ? { done: true } : { done: false, learned: view.stats.learned }
    await new Promise((r) => setTimeout(r, 100))
  }
  return null
}

/**
 * A player who has not finished the required set lands in Firstlight, at the place their next
 * step is. Asked for Origin's card, a start with no card, "Go to Origin" and the tutorial
 * card's way back; a card for any other world opens that world instead. Returns:
 *   'village'  they were put inside Origin, at the step's place
 *   'space'    flying is what is left: they stay out at the portal (the pointer leads on from there)
 *   'done'     the required set is behind them: carry on, and Origin's card lands inside
 *   null       it can't be known (no session, an outage): carry on as before
 */
export async function landInFirstlight(): Promise<'village' | 'space' | 'done' | null> {
  const l = await ladder()
  if (!l) return null
  landed = true
  if (l.done) return 'done'
  // Asked from outside any place, so the walk through the gate is not a landing of its own
  const step = tutorialStep(l.learned, { in: 'space' })
  const to = step && landing(step)
  if (!to) return step ? 'space' : 'done'
  const dx = to.face.x - to.at.x
  const dz = to.face.z - to.at.z
  const len = Math.hypot(dx, dz) || 1
  const universe = useUniverseStore.getState()
  if (universe.activeWorldId && universe.activeWorldId !== ORIGIN_WORLD_ID) universe.exitWorld(true)
  // A little apart, so a room of people handed cards together don't start inside each other (alone or not, they are solid to nobody)
  const at = { x: to.at.x + (Math.random() - 0.5) * 2, z: to.at.z + (Math.random() - 0.5) * 1 }
  if (useUniverseStore.getState().activeWorldId === ORIGIN_WORLD_ID) {
    interiorController.arriveAt({ x: at.x, y: interiorController.state.y, z: at.z }, to.face, 0)
  } else {
    interiorController.restoreOnNextReset({ x: at.x, z: at.z, fx: dx / len, fz: dz / len })
    useUniverseStore.getState().enterWorld(ORIGIN_WORLD_ID)
  }
  onLanded()
  return 'village'
}

/**
 * A locked tool pointed here (Q12): put the player in front of the teacher who shows it,
 * facing them, from wherever they are. The talking is theirs to start.
 */
export function goToTeacher(t: Teacher): void {
  const to = standBefore(t)
  const universe = useUniverseStore.getState()
  if (universe.activeWorldId === ORIGIN_WORLD_ID) {
    interiorController.arriveAt({ x: to.at.x, y: interiorController.state.y, z: to.at.z }, to.face, 0)
    return
  }
  if (universe.activeWorldId) universe.exitWorld(true)
  const dx = to.face.x - to.at.x
  const dz = to.face.z - to.at.z
  const len = Math.hypot(dx, dz) || 1
  interiorController.restoreOnNextReset({ x: to.at.x, z: to.at.z, fx: dx / len, fz: dz / len })
  useUniverseStore.getState().enterWorld(ORIGIN_WORLD_ID)
  onLanded()
}
