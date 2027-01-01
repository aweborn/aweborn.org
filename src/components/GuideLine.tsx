/**
 * The guide's step, said inside the tool's own sheet (Phase 11; `shared/guides.ts`).
 *
 * While a making sheet is open the guide's card stands aside (`GuideCard`): a card over a
 * sheet would cover the field the step is about. The sheet carries the step instead, as one
 * short strip at its top. Nothing to press: doing the thing moves it on. On a phone Make opens
 * the Library first, so the Library carries the step that says which tab to tap.
 */
import { guideCount, guideTabLine, guideWords, type GuideTool } from '@aweborn/shared/guides'
import { useGuideStore } from '../stores/guideStore'
import { useTutorialStore } from '../stores/tutorialStore'
import { useGuideLine } from '../hooks/useGuideLine'

/** `tool`: the sheet's own tool. Left out (the Library, which Make opens first): only the step that says which tab to open. */
export function GuideLine({ tool }: { tool?: GuideTool }) {
  const inHand = useGuideStore((s) => s.tool)
  const step = useGuideStore((s) => s.step)
  const where = useGuideStore((s) => s.where)
  const hasWorld = useGuideStore((s) => s.hasWorld)
  const tutorial = useTutorialStore((s) => s.step !== null)
  const fill = useGuideLine()
  if (!inHand || !step || tutorial || (tool ? inHand !== tool : step !== 'open')) return null
  // In the Library on a phone, Make is open already: the step is the tab in the row above
  const inLibrary = !tool
  tool = inHand
  const touch = document.documentElement.classList.contains('touch-ui')
  const words = guideWords(tool, step, { hasWorld, where })
  const count = guideCount(tool, step)
  return (
    <p id="guide-line" className="guide-line" role="status" data-guide={tool} data-step={step}>
      {count && <span className="guide-line__count">{count.n} / {count.of}</span>}
      <strong className="guide-line__title">{words.title}</strong>
      <span className="guide-line__text">{touch && inLibrary ? guideTabLine(tool) : fill(touch ? words.touch : words.keys)}</span>
    </p>
  )
}
