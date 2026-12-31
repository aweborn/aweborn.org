/**
 * The guides' engine (Phase 11; `shared/guides.ts`): keeps the step in hand current.
 *
 * The step comes from the ladder (`progressStore` → `learned`), from where the player is and
 * from what is open, the way Firstlight's does (`systems/firstlight.ts`). With no ladder to
 * read (no session, an outage) or before the first flight there is no guide.
 */
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { guideInHand, guideNumber, guidesFinished, type GuideState, type GuideTool } from '@aweborn/shared/guides'
import { toolLockNow, useProgressStore } from '../stores/progressStore'
import { useGuideStore } from '../stores/guideStore'
import { useUniverseStore } from '../stores/universeStore'
import { useWorldStore } from '../stores/worldStore'
import { useSheetStore } from '../stores/sheetStore'
import { usePlannerStore } from '../stores/plannerStore'
import { useTutorialStore } from '../stores/tutorialStore'
import { getPlayerSnapshot } from '../lib/player'
import { ownsCurrentWorld } from '../lib/worldActor'
import { noteGuide } from '../lib/sessionTelemetry'

const TICK_MS = 300

/** The newest world this player planted that still stands. */
function homeWorld(): { id: string; name: string } | null {
  const me = getPlayerSnapshot()
  if (!me || me.isGuest) return null
  const mine = me.characters?.length ? me.characters : [me.playerId]
  let best: { id: string; name: string; createdAt: number } | null = null
  for (const w of useUniverseStore.getState().worlds.values()) {
    if (!mine.includes(w.creator)) continue
    if (!best || w.createdAt > best.createdAt) best = { id: w.id, name: w.name, createdAt: w.createdAt }
  }
  return best && { id: best.id, name: best.name }
}

function read(): { state: GuideState; home: { id: string; name: string } | null } | null {
  const view = useProgressStore.getState().view
  const me = getPlayerSnapshot()
  // A guide follows on from a teacher, and a teacher shows nothing before the first flight
  if (!view || !view.requiredDone || !me || me.isGuest) return null
  const world = useUniverseStore.getState().activeWorldId
  const home = homeWorld()
  const where: GuideState['where'] = world === null ? 'space' : world === ORIGIN_WORLD_ID ? 'origin' : ownsCurrentWorld() ? 'own' : 'other'
  const planner = usePlannerStore.getState()
  return {
    home,
    state: {
      saved: !me.isAnonymous,
      where,
      hasWorld: home !== null || where === 'own',
      sheet: useSheetStore.getState().sheet,
      learned: view.stats.learned,
      planned: where === 'own' && planner.worldId === world && planner.blueprint !== null,
      making: useGuideStore.getState().making,
      gameSaved: where === 'own' && useWorldStore.getState().loaded && !!useWorldStore.getState().meta?.game,
    },
  }
}

function tick(): void {
  const store = useGuideStore.getState()
  const r = read()
  const live = (): GuideTool[] => useGuideStore.getState().begun.filter((t) => !useGuideStore.getState().ended.includes(t))
  if (!r || (live().length === 0 && store.tool === null)) {
    if (store.tool !== null) useGuideStore.setState({ tool: null, step: null })
    return
  }
  const { state, home } = r
  // A guide whose tool has now been used is over. The one that was in hand says so once (GuideCard)
  for (const tool of guidesFinished(live(), state)) {
    store.end(tool)
    if (store.tool === tool) store.setFinished(tool)
    noteGuide(tool, guideNumber(tool, null))
  }
  let hand = guideInHand(live(), state)
  // The other three happen in a world of the player's own: with none yet, the World teacher's
  // guide comes first, if Plant is open to them and they have not said they know it
  if (hand?.step === 'home' && !state.hasWorld && !state.learned.world && !store.begun.includes('plant') && !toolLockNow('plant')) {
    store.begin('plant')
    hand = guideInHand(live(), state)
  }
  // The session's record keeps how far each guide got (the step in hand; "I know this" leaves it where it was)
  if (hand) noteGuide(hand.tool, guideNumber(hand.tool, hand.step))
  const now = useGuideStore.getState()
  if (now.tool !== (hand?.tool ?? null) || now.step !== (hand?.step ?? null) || now.where !== state.where || now.hasWorld !== state.hasWorld || now.home?.id !== home?.id || now.home?.name !== home?.name) {
    useGuideStore.setState({ tool: hand?.tool ?? null, step: hand?.step ?? null, where: state.where, hasWorld: state.hasWorld, home })
  }
}

/** A teacher showed a tool, or the player asked to be walked through it: its guide begins. */
export function beginGuide(tool: GuideTool): void {
  // The required tutorial's goodbye ("You can fly") gives way: one card at a time
  useTutorialStore.getState().setFinished(false)
  useGuideStore.getState().setFinished(null)
  useGuideStore.getState().begin(tool)
  tick()
}

/** "I know this": the guide ends without a word. */
export function skipGuide(tool: GuideTool): void {
  useGuideStore.getState().end(tool)
  tick()
}

let started = false
/** Start following the guides. Idempotent; runs for the page's life. */
export function startGuides(): void {
  if (started) return
  started = true
  tick()
  setInterval(tick, TICK_MS)
  useProgressStore.subscribe(tick)
  useSheetStore.subscribe(tick)
  useUniverseStore.subscribe((s, prev) => { if (s.activeWorldId !== prev.activeWorldId) tick() })
  if (import.meta.env.DEV) {
    ;(window as unknown as { awebornGuides: unknown }).awebornGuides = { store: useGuideStore, beginGuide, skipGuide }
  }
}
