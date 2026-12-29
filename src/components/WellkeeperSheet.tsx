/**
 * The Wellkeeper's sheet (Phase 11, Q8). Talking to the Wellkeeper inside Origin opens this:
 * his fixed lines, how the well stands, and one button that opens the giving sheet that the
 * portal in space used to open (DonationModal, Stripe unchanged). He never speaks first:
 * this only shows after the player walks up to him and presses the button.
 *
 * Phone first: it sits in the sheet slot above the thumbs and closes with a visible button.
 */
import { useEffect } from 'react'
import { WELLKEEPER_LINES, WELLKEEPER_NAME, wellFill, wellWords } from '@aweborn/shared/origin-interior'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { useOriginStore } from '../stores/originStore'
import { useUniverseStore } from '../stores/universeStore'
import { openGive } from '../stores/hudPrefsStore'

export function WellkeeperSheet() {
  const talking = useOriginStore((s) => s.talking)
  const inOrigin = useUniverseStore((s) => s.activeWorldId === ORIGIN_WORLD_ID)
  const words = useUniverseStore((s) => wellWords(wellFill(s.mana)))
  const close = () => useOriginStore.getState().setTalking(false)

  // Leaving Origin ends the talk
  useEffect(() => {
    if (!inOrigin) useOriginStore.getState().setTalking(false)
  }, [inOrigin])

  if (!talking || !inOrigin) return null

  return (
    <section id="wellkeeper-sheet" className="wellkeeper-sheet" aria-labelledby="wellkeeper-title">
      <header className="wellkeeper-head">
        <h2 id="wellkeeper-title" className="wellkeeper-title">{WELLKEEPER_NAME}</h2>
        <button id="wellkeeper-close" type="button" className="more-close" onClick={close} aria-label="Close">×</button>
      </header>
      <div className="wellkeeper-body">
        {WELLKEEPER_LINES.map((line) => (
          <p key={line} className="wellkeeper-line">{line}</p>
        ))}
        {words && <p className="wellkeeper-level">{words}</p>}
      </div>
      <div className="wellkeeper-actions">
        <button
          id="wellkeeper-give"
          type="button"
          className="wellkeeper-give"
          onClick={() => {
            close()
            openGive()
          }}
        >
          Give to the well
        </button>
        <a className="wellkeeper-link" href="/giving.html" target="_blank" rel="noopener">How giving works</a>
        <button id="wellkeeper-later" type="button" className="wellkeeper-later" onClick={close}>Not now</button>
      </div>
    </section>
  )
}
