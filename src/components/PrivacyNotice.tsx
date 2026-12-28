/**
 * "Our Privacy page changed": shown once to a player who was here before the change
 * (lib/privacyNotice.ts says who, and why). It stays until they close it, and stands aside
 * while a teleport notice is up. Nothing is sent anywhere when it is shown or closed.
 */
import { useEffect, useState } from 'react'
import { markPrivacyNoticeSeen, privacyNoticeDue, PRIVACY_NOTICE_LINES } from '../lib/privacyNotice'
import { useTeleportStore } from '../systems/TeleportSystem'

export function PrivacyNotice() {
  const [due, setDue] = useState(false)
  const teleporting = useTeleportStore((s) => s.notice !== null || s.pending)

  useEffect(() => {
    let live = true
    void privacyNoticeDue().then((d) => { if (live) setDue(d) }).catch(() => {})
    return () => { live = false }
  }, [])

  if (!due || teleporting) return null
  const close = () => { markPrivacyNoticeSeen(); setDue(false) }
  return (
    <section id="privacy-notice" className="privacy-notice" role="status" aria-labelledby="privacy-notice-title">
      <h2 id="privacy-notice-title" className="privacy-notice__title">Our Privacy page changed</h2>
      <ul className="privacy-notice__lines">
        {PRIVACY_NOTICE_LINES.map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="privacy-notice__actions">
        <a id="privacy-notice-read" className="privacy-notice__link" href="/privacy.html" target="_blank" rel="noopener">Read the Privacy page</a>
        <button type="button" id="privacy-notice-ok" className="privacy-notice__ok" onClick={close}>OK</button>
      </div>
    </section>
  )
}
