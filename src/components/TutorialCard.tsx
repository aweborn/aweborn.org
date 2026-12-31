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
import { teleportSystem, useTeleportStore } from '../systems/TeleportSystem'
import { useLastCard } from '../lib/lastCard'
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
  const card = useLastCard((s) => s.card)

  if (notice || sheet || indexOpen || chatOpen || toast || talkingTo) return null
  // The tutorial just ended in this page: say so once, and offer the world their card was for (Q1b), however far it is
  if (!step) {
    if (!finished || world !== null) return null
    const there = card && card.id !== ORIGIN_WORLD_ID ? card : null
    const close = () => useTutorialStore.getState().setFinished(false)
    return (
      <aside id="tutorial-card" className="tutorial-card tutorial-card--space tutorial-card--away" aria-live="polite" aria-label="First steps" data-step="done">
        <div className="tutorial-card__top">
          <strong className="tutorial-card__title">You can fly</strong>
        </div>
        {there
          ? <button type="button" id="tutorial-go" className="tutorial-card__back" onClick={() => { close(); void teleportSystem.teleportToId(there.id) }}>Take me to {there.name}</button>
          : <p className="tutorial-card__line">Follow the arrow to a world.</p>}
        <button type="button" id="tutorial-close" className="tutorial-card__skip" onClick={close}>{there ? 'I’ll fly' : 'Close'}</button>
      </aside>
    )
  }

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
    <aside id="tutorial-card" className={`tutorial-card${world === null ? ' tutorial-card--space' : ''}${away ? ' tutorial-card--away' : ''}`} aria-live="polite" aria-label="First steps" data-step={step}>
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
