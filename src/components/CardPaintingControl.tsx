import { useEffect, useState } from 'react'
import { makeEstimate } from '@aweborn/shared/make-costs'
import { AUTH_URL } from '../lib/player'
import { useUniverseStore } from '../stores/universeStore'

/**
 * For a world's makers, in its World Index detail: have the image model paint
 * the world's card from what the world holds (server: card-art.ts; a trial,
 * Alex 2026-12-23). The server writes the brief; nobody types a prompt. It
 * costs what a picture costs. Until a painting exists, and again if the makers
 * clear it, the card shows the built-in painting (lib/cardPainting.ts).
 */

type Phase = { at: 'idle' } | { at: 'painting'; jobId: string } | { at: 'failed'; message: string }

const post = (path: string, worldId: string) =>
  fetch(`${AUTH_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ worldId }),
  })

export function CardPaintingControl({ worldId }: { worldId: string }) {
  const painted = useUniverseStore((s) => !!s.worlds.get(worldId)?.cardArt)
  const [phase, setPhase] = useState<Phase>({ at: 'idle' })
  const [tick, setTick] = useState(0)
  const hold = makeEstimate('image')

  // Follow the job like any creation; the finished file reaches the card through the universe
  useEffect(() => {
    if (phase.at !== 'painting') return
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${AUTH_URL}/api/player/create/${phase.jobId}`, { credentials: 'include' })
        const j = res.ok ? ((await res.json()) as { status?: string; error?: string }) : null
        if (j?.status === 'complete') return setPhase({ at: 'idle' })
        if (j?.status === 'failed') {
          return setPhase({ at: 'failed', message: j.error === 'unsafe_output' ? 'That painting couldn’t be used. Try again.' : 'The painting didn’t come out. Nothing was charged. Try again.' })
        }
      } catch {
        /* offline for a moment: keep asking */
      }
      setTick((n) => n + 1)
    }, 2500)
    return () => clearTimeout(t)
  }, [phase, tick])

  const paint = async () => {
    setPhase({ at: 'painting', jobId: '' })
    try {
      const res = await post('/api/player/worlds/card-painting', worldId)
      const j = (await res.json().catch(() => ({}))) as { jobId?: string; message?: string }
      if (res.ok && j.jobId) setPhase({ at: 'painting', jobId: j.jobId })
      else setPhase({ at: 'failed', message: j.message ?? 'Couldn’t start the painting. Try again.' })
    } catch {
      setPhase({ at: 'failed', message: 'Couldn’t reach Aweborn. Try again when you’re online.' })
    }
  }

  const clear = async () => {
    const res = await post('/api/player/worlds/card-painting/clear', worldId).catch(() => null)
    if (!res?.ok) setPhase({ at: 'failed', message: 'Couldn’t change the card. Try again.' })
  }

  const busy = phase.at === 'painting'
  return (
    <div className="wi-paint">
      <div className="wi-actions">
        <button type="button" id="wi-paint-card" className="pa-btn pa-btn--ghost" onClick={paint} disabled={busy} aria-busy={busy}>
          {busy ? 'Painting…' : painted ? 'Paint it again' : 'Paint this card'}
        </button>
        {painted && !busy && (
          <button type="button" id="wi-paint-clear" className="pa-btn pa-btn--ghost" onClick={clear}>
            Use the built-in painting
          </button>
        )}
      </div>
      <p className="wi-hint" role="status">
        {phase.at === 'failed'
          ? phase.message
          : busy
            ? 'Painting what’s inside this world. About half a minute.'
            : `A painting of what’s inside this world, for every copy of its card. Holds up to ${hold} mana.`}
      </p>
    </div>
  )
}
