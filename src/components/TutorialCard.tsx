/**
 * The required tutorial's card (Phase 11, slice 3): the one step in hand, in a line.
 *
 * It takes the place of the old three-step controls guide (`OnboardingHint.tsx`, retired
 * with PLAYTEST item 10): the step comes from the ladder and from where the player stands
 * (`systems/firstlight.ts`), so the card never has a "Next" to press. Doing the thing moves it on.
 *
 * "I've played before" is here as well as in Your journey (Q2): twenty people handed a card
 * in a room include some who know how to walk.
 */
import { useState } from 'react'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { STEP_WORDS, TUTORIAL_STEPS, landing } from '@aweborn/shared/firstlight'
import { useTutorialStore } from '../stores/tutorialStore'
import { useUniverseStore } from '../stores/universeStore'
import { useTeleportStore } from '../systems/TeleportSystem'
import { useSheetStore } from '../stores/sheetStore'
import { useWorldIndexStore } from '../stores/worldIndexStore'
import { useChatStore } from '../stores/chatStore'
import { useKeyLabel } from '../stores/keybindingStore'
import { playedBefore } from '../stores/progressStore'
import { landInFirstlight } from '../systems/firstlight'

export function TutorialCard() {
  const step = useTutorialStore((s) => s.step)
  const world = useUniverseStore((s) => s.activeWorldId)
  const notice = useTeleportStore((s) => s.notice)
  const sheet = useSheetStore((s) => s.sheet)
  const indexOpen = useWorldIndexStore((s) => s.open)
  const chatOpen = useChatStore((s) => s.open)
  const keys: Record<string, string> = {
    forward: useKeyLabel('thrust'),
    sprint: useKeyLabel('warp'),
    jump: useKeyLabel('jump'),
    library: useKeyLabel('library'),
    use: useKeyLabel('kick'),
  }
  const [skipping, setSkipping] = useState<'no' | 'busy' | 'failed'>('no')

  if (!step || notice || sheet || indexOpen || chatOpen) return null

  const touch = document.documentElement.classList.contains('touch-ui')
  const words = STEP_WORDS[step]
  // A step that is done on Firstlight's ground, met somewhere else (they flew off, or walked out early): offer the way back
  const away = landing(step) !== null && world !== ORIGIN_WORLD_ID
  const line = (touch ? words.touch : words.keys).replace(/\{(\w+)\}/g, (_, k: string) => keys[k] ?? k)
  const skip = async () => {
    setSkipping('busy')
    setSkipping((await playedBefore()) ? 'no' : 'failed')
  }

  return (
    <aside id="tutorial-card" className="tutorial-card" aria-live="polite" aria-label="First steps" data-step={step}>
      <div className="tutorial-card__top">
        <span className="tutorial-card__count">{TUTORIAL_STEPS.indexOf(step) + 1} / {TUTORIAL_STEPS.length}</span>
        <strong className="tutorial-card__title">{away ? 'Your next step is in Firstlight' : words.title}</strong>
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
