/**
 * The required tutorial's card (Phase 11, slice 3): the one step in hand, in a line.
 *
 * It takes the place of the old three-step controls guide (`OnboardingHint.tsx`, retired
 * with PLAYTEST item 10): the step comes from the ladder and from where the player stands
 * (`systems/firstlight.ts`), so the card never has a "Next" to press. Doing the thing moves it on.
 *
 * "I've played before" is here as well as in Your journey (Q2): twenty people handed a card
 * in a room include some who know how to walk.
 *
 * In a world a card opened (Q1 taken back, Alex 2026-12-31) the first three steps are said
 * here as lightly as in Firstlight's lane, with every control on screen. After them the card
 * says that Firstlight teaches the rest and offers the way to Origin; "Stay here" puts it away
 * for that world. Nothing moves the player out of the world they tapped.
 */
import { useState } from 'react'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { ELSEWHERE_TITLES, STEP_WORDS, TUTORIAL_STEPS, landing, promptedElsewhere } from '@aweborn/shared/firstlight'
import { useTutorialStore } from '../stores/tutorialStore'
import { useUniverseStore } from '../stores/universeStore'
import { teleportSystem, useTeleportStore } from '../systems/TeleportSystem'
import { useSheetStore } from '../stores/sheetStore'
import { useWorldIndexStore } from '../stores/worldIndexStore'
import { useChatStore } from '../stores/chatStore'
import { useOriginStore } from '../stores/originStore'
import { useKeyLabel } from '../stores/keybindingStore'
import { playedBefore, useProgressStore } from '../stores/progressStore'
import { landInFirstlight } from '../systems/firstlight'

export function TutorialCard() {
  const step = useTutorialStore((s) => s.step)
  const world = useUniverseStore((s) => s.activeWorldId)
  const notice = useTeleportStore((s) => s.notice)
  const sheet = useSheetStore((s) => s.sheet)
  const indexOpen = useWorldIndexStore((s) => s.open)
  const chatOpen = useChatStore((s) => s.open)
  const talkingTo = useOriginStore((s) => s.talkingTo)
  // A level or chapter toast sits where the card does and says what comes next: one thing at a time
  const toast = useProgressStore((s) => s.toast)
  const keys: Record<string, string> = {
    forward: useKeyLabel('thrust'),
    sprint: useKeyLabel('sprint'),
    jump: useKeyLabel('jump'),
    library: useKeyLabel('library'),
    use: useKeyLabel('kick'),
  }
  const [skipping, setSkipping] = useState<'no' | 'busy' | 'failed'>('no')
  const finished = useTutorialStore((s) => s.finished)
  const stayIn = useTutorialStore((s) => s.stayIn)

  if (notice || sheet || indexOpen || chatOpen || toast || talkingTo) return null
  // The tutorial just ended in this page: say so once. (Until 2026-12-31 it offered "Take me to" the card's
  // world here; a card now opens its world on the first tap, and the card portal inside Origin leads back to it.)
  if (!step) {
    if (!finished || world !== null) return null
    const close = () => useTutorialStore.getState().setFinished(false)
    return (
      <aside id="tutorial-card" className="tutorial-card tutorial-card--space tutorial-card--away" aria-live="polite" aria-label="First steps" data-step="done">
        <div className="tutorial-card__top">
          <strong className="tutorial-card__title">You can fly</strong>
        </div>
        <p className="tutorial-card__line">Follow the arrow to a world.</p>
        <button type="button" id="tutorial-close" className="tutorial-card__skip" onClick={close}>Close</button>
      </aside>
    )
  }

  const touch = document.documentElement.classList.contains('touch-ui')
  const words = STEP_WORDS[step]
  // In a world a card opened: walk, sprint and jump are prompted there; the rest is Firstlight's
  const elsewhere = world !== null && world !== ORIGIN_WORLD_ID
  if (elsewhere && !promptedElsewhere(step) && landing(step) !== null) {
    if (stayIn === world) return null
    return (
      <aside id="tutorial-card" className="tutorial-card tutorial-card--away" aria-live="polite" aria-label="First steps" data-step={step} data-elsewhere="rest">
        <div className="tutorial-card__top">
          <strong className="tutorial-card__title">Firstlight teaches the rest</strong>
        </div>
        <button type="button" id="tutorial-origin" className="tutorial-card__back" onClick={() => void teleportSystem.goToOrigin()}>Take me to Origin</button>
        <button type="button" id="tutorial-stay" className="tutorial-card__skip" onClick={() => useTutorialStore.getState().setStayIn(world)}>Stay here</button>
      </aside>
    )
  }
  // A step that is done on Firstlight's ground, met out in space (they flew off, or walked out early): offer the way back
  const away = landing(step) !== null && world !== ORIGIN_WORLD_ID && !elsewhere
  const line = (touch ? words.touch : words.keys).replace(/\{(\w+)\}/g, (_, k: string) => keys[k] ?? k)
  const skip = async () => {
    setSkipping('busy')
    setSkipping((await playedBefore()) ? 'no' : 'failed')
  }

  return (
    <aside id="tutorial-card" className={`tutorial-card${world === null ? ' tutorial-card--space' : ''}${away ? ' tutorial-card--away' : ''}`} aria-live="polite" aria-label="First steps" data-step={step} data-elsewhere={elsewhere ? 'step' : undefined}>
      <div className="tutorial-card__top">
        <span className="tutorial-card__count">{TUTORIAL_STEPS.indexOf(step) + 1} / {TUTORIAL_STEPS.length}</span>
        <strong className="tutorial-card__title">{away ? 'Your next step is in Firstlight' : (elsewhere && ELSEWHERE_TITLES[step]) || words.title}</strong>
      </div>
      {away
        ? <button type="button" id="tutorial-back" className="tutorial-card__back" onClick={() => void landInFirstlight()}>Take me there</button>
        : <p className="tutorial-card__line">{line}</p>}
      <button type="button" id="tutorial-skip" className="tutorial-card__skip" disabled={skipping === 'busy'} onClick={() => void skip()}>
        {skipping === 'failed' ? 'That didn’t work. Try again' : 'I’ve played before'}
      </button>
    </aside>
  )
}
