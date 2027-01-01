/**
 * "Research now has its own switch": shown once to a saved player who was a research
 * candidate through the 18+ switch before 2026-12-31. They are out of research until
 * they say yes. "Read and choose" opens the player panel, where the question is open
 * (ResearchChoice.tsx); "No thanks" answers it here. Either way it isn't shown again.
 */
import { useState, useSyncExternalStore } from 'react'
import { getResearchSnapshot, leaveResearch, subscribeResearch } from '../lib/research'
import { OPEN_ACCOUNT_EVENT } from './ManaSeal'

export function ResearchAsk() {
  const research = useSyncExternalStore(subscribeResearch, getResearchSnapshot, getResearchSnapshot)
  const [hidden, setHidden] = useState(false)
  if (!research.ask || hidden) return null
  return (
    <div className="research-ask" role="status" id="research-ask">
      <p className="research-ask-text">Research now has its own switch. You’re not part of it unless you choose to be.</p>
      <div className="research-ask-actions">
        <button
          type="button"
          id="research-ask-read"
          className="steer-banner-btn"
          onClick={() => {
            setHidden(true)
            window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_EVENT))
          }}
        >
          Read and choose
        </button>
        <button type="button" id="research-ask-no" className="research-ask-no" onClick={() => { setHidden(true); void leaveResearch() }}>
          No thanks
        </button>
      </div>
    </div>
  )
}
