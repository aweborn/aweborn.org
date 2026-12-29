import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type { WorldIndexEntry } from '@aweborn/shared/crdt-schema'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { useIndexEntries, useWorldIndexStore } from '../stores/worldIndexStore'
import { getPlayerSnapshot, subscribePlayer } from '../lib/player'
import { WorldCard } from './WorldCard'

/**
 * First-visit card reveal (Phase 08B): the face-down card appears, flips to
 * show the world's art, holds, then flies into the HUD's World Index chip.
 * Origin gets it on first sighting (it is where everyone starts): everyone's first card.
 */

const REVEAL_MS = 3800
const NO_CHARACTERS: readonly string[] = []

/** Reveals already shown (survives remounts; a reveal queued during loading still plays once). */
let lastPlayedSeq = 0

export function CardReveal() {
  const reveal = useWorldIndexStore((s) => s.reveal)
  // Through the 18+ door: an 18+ world's card is revealed under its real name (you only get one with Show 18+ on)
  const entries = useIndexEntries()
  const player = useSyncExternalStore(subscribePlayer, getPlayerSnapshot)
  const [active, setActive] = useState<{ entry: WorldIndexEntry; seq: number; fly: CSSProperties } | null>(null)

  useEffect(() => {
    if (!reveal || reveal.seq <= lastPlayedSeq) return
    const entry = entries.get(reveal.worldId)
    if (!entry) return
    lastPlayedSeq = reveal.seq

    // Where to fly: the HUD chip, or the dock's Index button on touch (whichever
    // is showing; fall back to the top-left corner).
    const chip = ['world-index-chip', 'touch-dock-index']
      .map((id) => document.getElementById(id)?.getBoundingClientRect())
      .find((r) => r && r.width > 0)
    const tx = (chip ? chip.left + chip.width / 2 : 80) - window.innerWidth / 2
    const ty = (chip ? chip.top + chip.height / 2 : 80) - window.innerHeight / 2
    setActive({ entry, seq: reveal.seq, fly: { '--cr-tx': `${tx}px`, '--cr-ty': `${ty}px` } as CSSProperties })
  }, [reveal, entries])

  const activeSeq = active?.seq
  // While a card is being revealed, the HUD's pointer to the locked world steps aside (index.css)
  useEffect(() => {
    if (!activeSeq) return
    document.documentElement.classList.add('card-revealing')
    return () => document.documentElement.classList.remove('card-revealing')
  }, [activeSeq])
  useEffect(() => {
    if (!activeSeq) return
    const t = setTimeout(() => setActive(null), REVEAL_MS)
    return () => clearTimeout(t)
  }, [activeSeq])

  if (!active) return null
  const { entry } = active
  const isOrigin = entry.worldId === ORIGIN_WORLD_ID
  const name = entry.world?.name ?? 'A new world'

  return (
    <div key={active.seq} className="cr-overlay" role="status" aria-live="polite" style={active.fly}>
      <div className="cr-burst" style={{ '--wc-color': entry.world?.color ?? '#e8b94a' } as CSSProperties} />
      <div className="cr-fly">
        <div className="cr-flip">
          <WorldCard entry={entry} myCharacters={player?.characters ?? NO_CHARACTERS} face="back" className="cr-side cr-side--back" />
          <WorldCard entry={entry} myCharacters={player?.characters ?? NO_CHARACTERS} face="front" live className="cr-side cr-side--front" />
        </div>
      </div>
      <p className="cr-caption">
        <span className="cr-kicker">{isOrigin ? 'Your first card' : 'New card'}</span>
        <span className="cr-name">{name}</span>
        <span className="cr-hint">
          Added to your World Index · <kbd>M</kbd>
        </span>
      </p>
    </div>
  )
}
