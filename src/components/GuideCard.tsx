/**
 * A guided first use of a making tool (Phase 11; `shared/guides.ts`): the one step in hand,
 * in the required tutorial's card and in its place.
 *
 * A teacher in Firstlight shows a tool and sends the player out; this card goes with them.
 * It has no "Next": doing the thing moves it on (`systems/guides.ts`). While the tool's own
 * sheet is open the step is said inside the sheet instead (`GuideLine`), so the card never
 * sits on a sheet. "I know this" ends the guide for someone who has played before.
 */
import { useEffect } from 'react'
import { GUIDE_DONE, guideCount, guideWords } from '@aweborn/shared/guides'
import { TOOL_LABELS } from '@aweborn/shared/progress'
import { TEACHERS } from '@aweborn/shared/teachers'
import { useGuideStore } from '../stores/guideStore'
import { useTutorialStore } from '../stores/tutorialStore'
import { useUniverseStore } from '../stores/universeStore'
import { teleportSystem, useTeleportStore } from '../systems/TeleportSystem'
import { useSheetStore } from '../stores/sheetStore'
import { useWorldIndexStore } from '../stores/worldIndexStore'
import { useChatStore } from '../stores/chatStore'
import { useOriginStore } from '../stores/originStore'
import { toolLockNow, useProgressStore } from '../stores/progressStore'
import { goToTeacher } from '../systems/firstlight'
import { skipGuide, startGuides } from '../systems/guides'
import { openAccount } from './ManaSeal'
import { useGuideLine } from '../hooks/useGuideLine'

export function GuideCard() {
  const tool = useGuideStore((s) => s.tool)
  const step = useGuideStore((s) => s.step)
  const where = useGuideStore((s) => s.where)
  const hasWorld = useGuideStore((s) => s.hasWorld)
  const home = useGuideStore((s) => s.home)
  const finished = useGuideStore((s) => s.finished)
  const world = useUniverseStore((s) => s.activeWorldId)
  const notice = useTeleportStore((s) => s.notice)
  const sheet = useSheetStore((s) => s.sheet)
  const indexOpen = useWorldIndexStore((s) => s.open)
  const chatOpen = useChatStore((s) => s.open)
  const talking = useOriginStore((s) => s.talking || s.talkingTo !== null)
  const toast = useProgressStore((s) => s.toast)
  const journeyOpen = useProgressStore((s) => s.open)
  // The required tutorial's own card comes first (its goodbye, or a step for a ladder that was started again)
  const tutorial = useTutorialStore((s) => s.step !== null || s.finished)
  const fill = useGuideLine()
  // This card loads after the scene, with the rest of the late interface: the guides start with it
  useEffect(() => startGuides(), [])

  if (notice || sheet || indexOpen || chatOpen || toast || talking || journeyOpen || tutorial) return null
  const space = world === null ? ' tutorial-card--space' : ''

  if (finished) {
    const said = GUIDE_DONE[finished]
    return (
      <aside id="guide-card" className={`tutorial-card guide-card${space}`} aria-live="polite" aria-label={`${TOOL_LABELS[finished]}: first use`} data-guide={finished} data-step="done">
        <div className="tutorial-card__top">
          <strong className="tutorial-card__title">{said.title}</strong>
        </div>
        <p className="tutorial-card__line">{said.line}</p>
        <button type="button" id="guide-close" className="tutorial-card__skip" onClick={() => useGuideStore.getState().setFinished(null)}>Close</button>
      </aside>
    )
  }
  if (!tool || !step) return null

  const touch = document.documentElement.classList.contains('touch-ui')
  const words = guideWords(tool, step, { hasWorld, where })
  const count = guideCount(tool, step)
  // What a step can do for the player, where there is something: save, the way to their world, or to the World teacher
  let act: { id: string; label: string; go: () => void } | null = null
  if (step === 'save') act = { id: 'guide-save', label: 'Save your player', go: openAccount }
  else if ((step === 'home' || step === 'enter') && home) act = { id: 'guide-go', label: `Take me to ${home.name}`, go: () => void teleportSystem.teleportToId(home.id) }
  else if (step === 'home' && !hasWorld && toolLockNow('plant')) act = { id: 'guide-teacher', label: 'Take me to the World teacher', go: () => goToTeacher(TEACHERS.world) }

  return (
    <aside id="guide-card" className={`tutorial-card guide-card${space}${act ? ' tutorial-card--away' : ''}`} aria-live="polite" aria-label={`${TOOL_LABELS[tool]}: first use`} data-guide={tool} data-step={step}>
      <div className="tutorial-card__top">
        {count && <span className="tutorial-card__count">{count.n} / {count.of}</span>}
        <strong className="tutorial-card__title">{words.title}</strong>
      </div>
      <p className="tutorial-card__line guide-card__line">{fill(touch ? words.touch : words.keys)}</p>
      {act && <button type="button" id={act.id} className="tutorial-card__back" onClick={act.go}>{act.label}</button>}
      <button type="button" id="guide-skip" className="tutorial-card__skip" onClick={() => skipGuide(tool)}>I know this</button>
    </aside>
  )
}
