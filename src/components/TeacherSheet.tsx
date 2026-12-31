/**
 * A teacher's sheet (Phase 11, slice 4, Q12). Talking to a teacher in Firstlight opens this:
 * their fixed lines (what the tool is and what it needs), and one button, "Show me", that
 * opens the tool for good. A teacher never speaks first: this only shows after the player
 * walks up and presses the button.
 *
 * None of these tools can be used inside Origin, so the teacher shows and sends: once the
 * tool is open the sheet says where to go to use it.
 *
 * Phone first: it sits in the Wellkeeper's sheet slot, above the thumbs, and closes with a
 * visible button.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { TOOL_LABELS } from '@aweborn/shared/progress'
import { TEACHERS, teacherOffer, teacherState } from '@aweborn/shared/teachers'
import { useOriginStore } from '../stores/originStore'
import { useUniverseStore } from '../stores/universeStore'
import { teach, useProgressStore } from '../stores/progressStore'
import { getPlayerSnapshot, subscribePlayer } from '../lib/player'
import { openAccount } from './ManaSeal'
import { guideOffered } from '@aweborn/shared/guides'
import { useGuideStore } from '../stores/guideStore'
import { beginGuide } from '../systems/guides'

/** The tools that only a saved player can use (the server's rule; here it is said before the walk out). */
const NEEDS_SAVED = new Set(['plant', 'plan', 'create'])

export function TeacherSheet() {
  const id = useOriginStore((s) => s.talkingTo)
  const inOrigin = useUniverseStore((s) => s.activeWorldId === ORIGIN_WORLD_ID)
  const view = useProgressStore((s) => s.view)
  const player = useSyncExternalStore(subscribePlayer, getPlayerSnapshot, getPlayerSnapshot)
  const [busy, setBusy] = useState<'no' | 'busy' | 'failed'>('no')
  // Is this teacher's guide running (begun and not ended)?
  const guiding = useGuideStore((s) => { const tool = id ? TEACHERS[id].tool : ''; return (s.begun as string[]).includes(tool) && !(s.ended as string[]).includes(tool) })
  const close = () => useOriginStore.getState().setTalkingTo(null)

  // Leaving Origin ends the talk
  useEffect(() => {
    if (!inOrigin) useOriginStore.getState().setTalkingTo(null)
  }, [inOrigin])
  useEffect(() => setBusy('no'), [id])

  if (!id || !inOrigin) return null
  const t = TEACHERS[id]
  // No ladder to read (no session, an outage): nothing is locked, so there is nothing to open
  const state = view ? teacherState(view.requiredDone, view.stats.taught ?? {}, t) : 'shown'
  const unsaved = NEEDS_SAVED.has(t.tool) && (!player || player.isAnonymous || player.isGuest)

  const show = async () => {
    setBusy('busy')
    const ok = await teach(t.tool)
    setBusy(ok ? 'no' : 'failed')
    // The guide follows on from here: it goes out of the door with them (shared/guides.ts)
    const shown = t.tool
    if (ok && guideOffered(shown, useProgressStore.getState().view?.stats.learned ?? {})) beginGuide(shown)
  }
  // Shown earlier and not used yet (or the guide was put away): the teacher can still walk them through it
  const tool = t.tool
  const canGuide = state === 'shown' && !guiding && !!view && guideOffered(tool, view.stats.learned) ? tool : null

  return (
    <section id="teacher-sheet" className="wellkeeper-sheet teacher-sheet" data-teacher={t.id} data-state={state} aria-labelledby="teacher-title">
      <header className="wellkeeper-head">
        <h2 id="teacher-title" className="wellkeeper-title">{t.name}</h2>
        <button id="teacher-close" type="button" className="more-close" onClick={close} aria-label="Close">×</button>
      </header>
      <div className="wellkeeper-body">
        {/* Once the tool is open the sheet is short: where to go, and nothing to read again */}
        {state !== 'shown' && t.lines.map((line) => (
          <p key={line} className="wellkeeper-line">{line}</p>
        ))}
        <p id="teacher-offer" className="wellkeeper-level" role="status">{teacherOffer(state, t)}</p>
        {state === 'shown' && unsaved && (
          <p className="wellkeeper-line">{TOOL_LABELS[t.tool]} needs a saved player. Saving is free and keeps what you make.</p>
        )}
        {busy === 'failed' && <p className="wellkeeper-line" role="alert">That didn’t go through. Try again in a moment.</p>}
      </div>
      <div className="wellkeeper-actions">
        {state === 'show' && (
          <button id="teacher-show" type="button" className="wellkeeper-give" onClick={() => void show()} disabled={busy === 'busy'}>
            Show me
          </button>
        )}
        {canGuide && (
          <button id="teacher-guide" type="button" className="wellkeeper-give" onClick={() => { beginGuide(canGuide); close() }}>
            Guide me
          </button>
        )}
        {state === 'shown' && unsaved && !canGuide && (
          <button id="teacher-save" type="button" className="wellkeeper-give" onClick={() => { close(); openAccount() }}>
            Save your player
          </button>
        )}
        <button id="teacher-later" type="button" className="wellkeeper-later" onClick={close}>{state === 'show' ? 'Not now' : 'Close'}</button>
      </div>
    </section>
  )
}
