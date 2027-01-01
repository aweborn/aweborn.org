/**
 * Who Aweborn is, on the game's first screen (2026-12-30, AWE-144).
 *
 * A visitor's first screen is Firstlight's first step. Until then the mission line was on
 * the loading screen and inside the "Save · Sign in" panel only, so someone who opened
 * aweborn.org to find out what Aweborn is saw a game and nothing else (Google's Ad Grants
 * review among them). This puts the line and a link to the About page on that first screen:
 * the whole line at a desk, a short form of it on a phone.
 *
 * It is there for the first step only ("Walk to the light") and goes when the step is done:
 * a player who has walked has read it or passed it, and the later steps bring up the dock
 * and the other controls where it sits. After that the way to the About page is the
 * wordmark (top left) and ••• More → About Aweborn.
 */
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { TUTORIAL_STEPS } from '@aweborn/shared/firstlight'
import { ABOUT_LINE, ABOUT_SHORT } from '../lib/about'
import { useTutorialStore } from '../stores/tutorialStore'
import { useUniverseStore } from '../stores/universeStore'
import { useSheetStore } from '../stores/sheetStore'
import { useWorldIndexStore } from '../stores/worldIndexStore'
import { useChatStore } from '../stores/chatStore'
import { useOriginStore } from '../stores/originStore'

export function AboutStrip() {
  const step = useTutorialStore((s) => s.step)
  const world = useUniverseStore((s) => s.activeWorldId)
  const sheet = useSheetStore((s) => s.sheet)
  const indexOpen = useWorldIndexStore((s) => s.open)
  const chatOpen = useChatStore((s) => s.open)
  const talkingTo = useOriginStore((s) => s.talkingTo)

  if (step !== TUTORIAL_STEPS[0] || world !== ORIGIN_WORLD_ID) return null
  if (sheet || indexOpen || chatOpen || talkingTo) return null
  return (
    <aside id="about-strip" className="about-strip" aria-label="About Aweborn">
      <p className="about-strip__line">
        {/* A phone gets the short form (Alex's answer on AWE-144, 2027-01-01): with the whole line, what is
            drawn over the world passed a quarter of a small phone's screen. The whole line is one tap away. */}
        <span className="about-strip__full">{ABOUT_LINE}</span>
        <span className="about-strip__short">{ABOUT_SHORT}</span>{' '}
        <a id="about-strip-link" className="about-strip__link" href="/about.html" target="_blank" rel="noopener">About Aweborn</a>
      </p>
    </aside>
  )
}
