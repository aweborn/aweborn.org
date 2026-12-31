/**
 * Aweborn: how this opening of the game went (Alex, 2026-12-23).
 *
 * Counts, in the browser, the few things that say whether the game worked for this person on
 * this device: how long the page was visible, how long the first load took, how smooth the
 * frames were, the round trip to the server, and how far through the first minute they got
 * (touched something, moved the star, entered a world, the steps of the controls guide).
 * The report is shared/session-report.ts; the server keeps one row per page load
 * (server/sync-service/src/play-sessions.ts). The Privacy page describes it.
 *
 * It never records what was typed, where the player went or who they are: no positions, no
 * text, no names. It costs one addition per frame and one small request every 30 seconds while
 * the page is visible, plus one as the page is hidden.
 *
 * Everything here is wrapped so that it can never break play: a failure to count or to send
 * is swallowed.
 */
import { FrameTally, FRAME_GAP_MS, SESSION_REPORT_VERSION, type OnboardingState, type SessionGl, type SessionReport } from '@aweborn/shared/session-report'
import type { GuideTool } from '@aweborn/shared/guides'
import { AUTH_URL } from './player'
import { useQualityStore } from '../stores/qualityStore'
import { useUniverseStore } from '../stores/universeStore'
import { flightController } from '../systems/FlightController'
import { interiorController } from '../systems/InteriorController'
import { ORIGIN_WORLD_ID, parseTeleportLink } from '@aweborn/shared/crdt-schema'
import { arrivedByAd } from './adClick'

/** While visible, the numbers so far are sent this often. */
const REPORT_MS = 30_000
/** The first report goes early, so a session that ends in seconds still leaves a row. */
const FIRST_REPORT_MS = 5000
/** The star has "moved" once it is this far (world units) from where it was at the first touch. */
const MOVED_DISTANCE = 3
/** The frames of this long after the scene comes up are also counted on their own. */
const FIRST_WINDOW_MS = 10_000
const VISIT_KEY = 'aweborn.visits'
const ONBOARDING_KEY = 'aweborn.onboarding.v1'

/** The address is rewritten once a link has been followed, so remember how this page load began. */
const bootedFromLink = typeof window !== 'undefined' && parseTeleportLink(window.location.pathname) !== null

const sid = (() => {
  try {
    return crypto.randomUUID()
  } catch {
    return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  }
})()

/** ms since the page load began. */
const sinceStart = (): number => Math.round(performance.now())

const marks: { app: number | null; scene: number | null; input: number | null; move: number | null; world: number | null } = {
  app: null, scene: null, input: null, move: null, world: null,
}
const all = new FrameTally()
const first = new FrameTally()
const rtts: number[] = []
let visibleMs = 0
let visibleSince: number | null = null
let visit = 1
let worlds = 0
let declines = 0
let gl: SessionGl = 'ok'
let onboardingStep = 0
let tutorialStep = 0
const guideSteps: Record<GuideTool, number> = { plant: 0, plan: 0, create: 0, game: 0 }
let onboardingState: OnboardingState = 'showing'
let started = false
let lastSentAt = -Infinity

/** A milestone of the first load, kept the first time it happens. */
/**
 * Has this browser opened the game before this visit? Read from the visit count this file
 * already keeps (nothing new is stored). With storage blocked every visit looks like the first.
 */
export function hasPlayedBefore(): boolean {
  return visit > 1
}

export function markSession(name: 'app' | 'scene'): void {
  if (marks[name] === null) marks[name] = sinceStart()
}

/** The 3D scene could not be shown: no WebGL on this device, or it crashed into the fallback. */
export function noteGl(state: SessionGl): void {
  gl = state
}

/** The controls guide: how many of its steps are done, and how it ended. */
export function noteOnboarding(step: number, state?: OnboardingState): void {
  onboardingStep = Math.max(onboardingStep, step)
  if (state) onboardingState = state
}

/** The required tutorial (Phase 11): the furthest step this session has reached (`stepNumber`, 1 to 8). */
export function noteTutorial(step: number): void {
  tutorialStep = Math.max(tutorialStep, step)
}

/** A making tool's guide (Phase 11): the furthest step this session has had in hand (`guideNumber`). */
export function noteGuide(tool: GuideTool, step: number): void {
  guideSteps[tool] = Math.max(guideSteps[tool], step)
}

/** A measured round trip to the game server (serverClock.ts). */
export function noteRoundTrip(ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) return
  rtts.push(ms)
  if (rtts.length > 60) rtts.shift()
}

function visibleNow(): number {
  return Math.round(visibleMs + (visibleSince === null ? 0 : performance.now() - visibleSince))
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

function snapshot(): SessionReport {
  const q = useQualityStore.getState()
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  const n = navigator as Navigator & { deviceMemory?: number; standalone?: boolean }
  return {
    v: SESSION_REPORT_VERSION,
    sid,
    build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev',
    visit,
    entry: arrivedByAd ? 'ad' : bootedFromLink ? 'world-link' : 'direct',
    standalone: Boolean(window.matchMedia?.('(display-mode: standalone)').matches || n.standalone),
    automated: navigator.webdriver === true,
    device: {
      touch: (navigator.maxTouchPoints ?? 0) > 0,
      vw: window.innerWidth,
      vh: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
      cores: navigator.hardwareConcurrency || 0,
      memory: n.deviceMemory || 0,
    },
    ms: { visible: visibleNow(), ttfb: nav ? Math.round(nav.responseStart) : null, ...marks },
    frames: {
      n: all.n, p50: all.percentile(0.5), p95: all.percentile(0.95), slow: all.slowShare(), stalls: all.stalls,
      first: { n: first.n, p50: first.percentile(0.5), slow: first.slowShare() },
    },
    quality: { setting: q.setting, tier: q.setting === 'auto' ? q.autoTier : q.setting, declines },
    rtt: median(rtts),
    onboarding: { step: onboardingStep, state: onboardingState },
    tutorial: tutorialStep,
    guides: { ...guideSteps },
    worlds,
    gl,
  }
}

function send(): void {
  try {
    // Hiding a page fires two events in a row; one report is enough
    if (performance.now() - lastSentAt < 1000) return
    lastSentAt = performance.now()
    const report = snapshot()
    void fetch(`${AUTH_URL}/api/telemetry/session`, {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      // text/plain avoids a CORS preflight, which a closing tab can't wait for
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(report),
    }).catch(() => {})
  } catch {
    /* counting must never break play */
  }
}

function countVisit(): void {
  try {
    visit = (Number(localStorage.getItem(VISIT_KEY)) || 0) + 1
    localStorage.setItem(VISIT_KEY, String(visit))
    if (localStorage.getItem(ONBOARDING_KEY) === 'done') onboardingState = 'before'
  } catch {
    /* storage blocked: every visit looks like the first */
  }
}

/** Frame times, measured on the page's own animation frames while it is visible. */
function watchFrames(): void {
  let last = 0
  const tick = (t: number) => {
    if (last && document.visibilityState === 'visible') {
      const dt = t - last
      if (dt <= FRAME_GAP_MS) {
        all.add(dt)
        if (marks.scene !== null && t - marks.scene <= FIRST_WINDOW_MS) first.add(dt)
      }
    }
    last = t
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** The first touch, click or key; then, the first time the star is really somewhere else. */
function watchFirstMoves(): void {
  let from: { inWorld: boolean; x: number; y: number; z: number } | null = null
  const where = () => {
    const inWorld = useUniverseStore.getState().activeWorldId !== null
    const p = inWorld ? interiorController.state : flightController.position
    return { inWorld, x: p.x, y: p.y, z: p.z }
  }
  const onInput = () => {
    if (marks.input !== null) return
    marks.input = sinceStart()
    from = where()
    for (const type of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(type, onInput, true)
  }
  for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, onInput, { capture: true, passive: true })
  const poll = window.setInterval(() => {
    if (!from) return
    const now = where()
    // Entering or leaving a world jumps the position: measure again from the new place
    if (now.inWorld !== from.inWorld) { from = now; return }
    if (Math.hypot(now.x - from.x, now.y - from.y, now.z - from.z) >= MOVED_DISTANCE) {
      marks.move = sinceStart()
      window.clearInterval(poll)
    }
  }, 500)
}

/** Start counting. Call once, as early as the page can. */
export function startSessionTelemetry(): void {
  if (started || typeof window === 'undefined') return
  started = true
  try {
    countVisit()
    visibleSince = document.visibilityState === 'visible' ? performance.now() : null
    watchFrames()
    watchFirstMoves()

    let inside = useUniverseStore.getState().activeWorldId
    useUniverseStore.subscribe((s) => {
      if (s.activeWorldId === inside) return
      inside = s.activeWorldId
      // Origin is where everyone starts (since Phase 11 a first-timer lands inside it): not a world gone into
      if (!inside || inside === ORIGIN_WORLD_ID) return
      worlds++
      if (marks.world === null) marks.world = sinceStart()
    })
    let tier = useQualityStore.getState().autoTier
    useQualityStore.subscribe((s) => {
      if (s.setting === 'auto' && s.autoTier < tier) declines++
      tier = s.autoTier
    })

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        visibleSince = performance.now()
      } else {
        if (visibleSince !== null) visibleMs += performance.now() - visibleSince
        visibleSince = null
        send()
      }
    })
    window.addEventListener('pagehide', () => send())
    window.setTimeout(() => send(), FIRST_REPORT_MS)
    window.setInterval(() => {
      if (document.visibilityState === 'visible') send()
    }, REPORT_MS)
  } catch {
    /* counting must never break play */
  }
}
