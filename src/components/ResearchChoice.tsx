/**
 * Aweborn — taking part in research, in the saved player's panel.
 *
 * A switch of its own, apart from 18+ content (Alex, 2026-12-31: "tune it the way
 * academia will expect it so we can publish… it can only be open for people 18+").
 * Turning it on is not one tap: the player reads what they are agreeing to
 * (shared/research-consent.ts), ticks that they are 18 or older, and agrees. Turning it
 * off is one tap. Nobody is asked their age.
 */

import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { RESEARCH_CONSENT_ADULT, RESEARCH_CONSENT_POINTS, RESEARCH_CONSENT_SUMMARY } from '../../shared/research-consent'
import { getResearchSnapshot, joinResearch, leaveResearch, loadResearch, subscribeResearch } from '../lib/research'

export function ResearchChoice({ disabled }: { disabled?: boolean }) {
  const uid = useId()
  const research = useSyncExternalStore(subscribeResearch, getResearchSnapshot, getResearchSnapshot)
  const [fresh, setFresh] = useState(false)
  const [reading, setReading] = useState(false)
  const [adult, setAdult] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Ask again when the panel opens: it may have been changed on another screen
  useEffect(() => {
    let alive = true
    void loadResearch().then(() => {
      if (!alive) return
      setFresh(true)
      // A player who was in research through the 18+ switch is shown the question once, open
      if (getResearchSnapshot().ask) setReading(true)
    })
    return () => { alive = false }
  }, [])
  const on = fresh && research.loaded ? research.joined : null

  async function answer(join: boolean) {
    if (disabled || busy) return
    setBusy(true)
    setError(null)
    const r = join ? await joinResearch(adult) : await leaveResearch()
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setReading(false)
    setAdult(false)
  }

  function onSwitch() {
    if (disabled || busy || on === null) return
    if (on) void answer(false)
    else setReading((v) => !v)
  }

  return (
    <div className="pa-door pa-research" role="group" aria-labelledby={`${uid}-title`}>
      <div className="pa-door-row">
        <div className="pa-door-text">
          <p id={`${uid}-title`} className="pa-characters-title">Take part in research</p>
          <p className="pa-hint pa-hint--left">{on ? 'On' : 'Off'} · your choice · for players 18 or older</p>
        </div>
        <button
          type="button"
          id="player-research-switch"
          className={`pa-switch${on ? ' is-on' : ''}`}
          role="switch"
          aria-checked={on ?? false}
          aria-labelledby={`${uid}-title`}
          aria-describedby={`${uid}-note`}
          aria-expanded={!on ? reading : undefined}
          disabled={disabled || busy || on === null}
          onClick={onSwitch}
        >
          <span className="pa-switch-knob" aria-hidden="true" />
        </button>
      </div>
      <p id={`${uid}-note`} className="pa-door-note">
        {on
          ? 'You are taking part. What you do from when you turned this on is studied under a random research ID, never your name. Turn it off to stop, and it leaves our research.'
          : RESEARCH_CONSENT_SUMMARY}{' '}
        <a href="/privacy.html#taking-part" target="_blank" rel="noopener" id="player-research-privacy">How research works</a>
      </p>
      {reading && !on && (
        <div className="pa-research-sheet" id="player-research-consent">
          <dl className="pa-research-points">
            {RESEARCH_CONSENT_POINTS.map((p) => (
              <div key={p.title}>
                <dt>{p.title}</dt>
                <dd>{p.text}</dd>
              </div>
            ))}
          </dl>
          <label className="pa-research-adult" htmlFor={`${uid}-adult`}>
            <input
              id={`${uid}-adult`}
              className="pa-research-adult-box"
              type="checkbox"
              checked={adult}
              disabled={busy}
              onChange={(e) => setAdult(e.target.checked)}
            />
            <span>{RESEARCH_CONSENT_ADULT}</span>
          </label>
          <div className="pa-research-actions">
            <button type="button" id="player-research-agree" className="pa-btn" disabled={disabled || busy || !adult} onClick={() => void answer(true)}>
              I agree to take part
            </button>
            <button type="button" id="player-research-decline" className="pa-btn pa-btn--quiet" disabled={disabled || busy} onClick={() => void answer(false)}>
              No thanks
            </button>
          </div>
        </div>
      )}
      {error && <p className="pa-email-status pa-status--error" role="status" aria-live="polite">{error}</p>}
    </div>
  )
}
