import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { WorldIndexEntry } from '@aweborn/shared/crdt-schema'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { parseWorldLook } from '@aweborn/shared/world-look'
import { creatorLabel, formatCoords, isDreamtEdition, isFaceUp, liveWorldArt } from '../stores/worldIndexStore'
import { ART_LARGE, ART_SMALL, ORIGIN_ART_URL, cardArtUrl, cancelPainting, paintingKey, requestPainting, type CardPaintingSpec } from '../lib/cardArt'
import type { CardSetLabel } from '../lib/cardSets'
import { useUniverseStore } from '../stores/universeStore'

/**
 * A World Index card. Face-up = an HTML replica of the printed front
 * template (scripts/cards/lib/front.mjs: wallet-size 53.98 × 85.6 mm trim,
 * Jost, same palette and layout, positions in card millimetres via container
 * units). Face-down = the real printed back (public/cards/back.svg).
 *
 * The art window holds a painting of the world (lib/cardPainting.ts), in the
 * style of the printed Origin card: a view into the world's interior for a
 * world someone has shaped, a core of its own colour otherwise, and the same
 * painting veiled in mist for a Dreamt (Ghost) card. A world whose makers had
 * the image model paint its card shows that picture instead. Origin shows its
 * own printed painting.
 */

/** The painting: one canvas, painted once when it first comes on screen, again only if the world's look changes. */
function PaintedArt({ spec, large }: { spec: CardPaintingSpec; large: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const key = paintingKey(spec)
  const size = large ? ART_LARGE : ART_SMALL
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return
      requestPainting(canvas, spec)
      io.disconnect()
    })
    io.observe(canvas)
    return () => {
      io.disconnect()
      cancelPainting(canvas)
    }
    // `key` stands for `spec`: same key, same painting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, size.w])
  return <canvas ref={ref} className="wc-art-canvas" width={size.w} height={size.h} />
}

function CardArt({ entry, large }: { entry: WorldIndexEntry; large: boolean }) {
  const w = entry.world
  const dreamt = isDreamtEdition(entry)
  // The world as it is now if it's nearby, else as it was when this card last heard of it
  // Subscribed, so a new painting or a reshaped world repaints the card where it lies
  useUniverseStore((s) => s.worlds.get(entry.worldId))
  const live = liveWorldArt(entry.worldId)
  const rawLook = live ? live.look : w?.look
  const artUrl = cardArtUrl(live ? live.cardArt : w?.cardArt)
  const look = useMemo(() => parseWorldLook(rawLook), [rawLook])
  const isOrigin = entry.worldId === ORIGIN_WORLD_ID
  // Origin's painting is a file; if it can't load (offline, first visit), paint its golden core instead
  const [originArtFailed, setOriginArtFailed] = useState(false)
  if (isOrigin && !originArtFailed) {
    return (
      <div className="wc-art wc-art--image" aria-hidden="true">
        <img src={ORIGIN_ART_URL} alt="" draggable={false} onError={() => setOriginArtFailed(true)} />
      </div>
    )
  }
  const spec: CardPaintingSpec = isOrigin
    ? { id: entry.worldId, name: 'Origin', color: '#e8b94a', ghost: false, look: null }
    : { id: entry.worldId, name: w?.name ?? '', color: w?.color ?? '#8b8fa8', ghost: dreamt, look, artUrl }
  return (
    <div className="wc-art" aria-hidden="true">
      <PaintedArt spec={spec} large={large} />
    </div>
  )
}

/** The mark (three circles) from the card footer / favicon. */
function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="122 152 159 99" aria-hidden="true">
      <circle cx="177" cy="198" r="55" fill="#5b8cb8" />
      <circle cx="247" cy="217" r="34" fill="#a480b8" />
      <circle cx="234" cy="173" r="21" fill="#e8c860" />
    </svg>
  )
}

interface WorldCardProps {
  entry: WorldIndexEntry
  myCharacters: readonly string[]
  /** Interactive (hover tilt + glare). */
  tilt?: boolean
  /** Force a face (CardReveal flips between them). */
  face?: 'front' | 'back'
  /** A large card (detail view, reveal): paint the art at full size. */
  live?: boolean
  /** The card's set (M6d): name in the footer, number top-right. Default: "World Index". */
  setLabel?: CardSetLabel
  className?: string
}

export function WorldCard({ entry, myCharacters, tilt = false, face, live = false, setLabel, className }: WorldCardProps) {
  const ref = useRef<HTMLDivElement>(null)
  const showFront = face ? face === 'front' : isFaceUp(entry)
  const w = entry.world
  const color = w?.color ?? '#8b8fa8'
  const dreamt = isDreamtEdition(entry)

  const onMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current
    if (!el || e.pointerType === 'touch') return
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    el.style.setProperty('--wc-rx', `${(0.5 - y) * 10}deg`)
    el.style.setProperty('--wc-ry', `${(x - 0.5) * 12}deg`)
    el.style.setProperty('--wc-gx', `${x * 100}%`)
    el.style.setProperty('--wc-gy', `${y * 100}%`)
  }, [])
  const onLeave = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.style.removeProperty('--wc-rx')
    el.style.removeProperty('--wc-ry')
  }, [])

  return (
    <div
      ref={ref}
      className={`wc${tilt ? ' wc--tilt' : ''}${dreamt ? ' wc--dreamt' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--wc-color': color } as CSSProperties}
      onPointerMove={tilt ? onMove : undefined}
      onPointerLeave={tilt ? onLeave : undefined}
    >
      {showFront ? (
        <div className={`wc-face wc-front${setLabel?.number ? ' wc-front--numbered' : ''}`}>
          <span className="wc-name">{w?.name ?? 'A faded world'}</span>
          {setLabel?.number && <span className="wc-setno">{setLabel.number}</span>}
          {dreamt && (
            <span className="wc-edition" title="Dreamt Edition — discovered while still a Ghost outside the Living Frontier">
              ◇ Dreamt
            </span>
          )}
          <CardArt entry={entry} large={live} />
          <span className="wc-by">
            by <strong>{creatorLabel(w?.creator, myCharacters)}</strong>
          </span>
          {w && (
            <span className="wc-loc">
              {formatCoords(w.position)} · SECTOR {w.sector}
            </span>
          )}
          <span className="wc-rule" />
          <Mark className="wc-mark" />
          <span className="wc-set">{setLabel?.name ?? 'World Index'}</span>
          <span className="wc-hint">aweborn.org</span>
          {entry.visitCount > 0 && (
            <span className="wc-visits" title={`${entry.visitCount} visit${entry.visitCount === 1 ? '' : 's'}`}>
              ×{entry.visitCount}
            </span>
          )}
          {tilt && <span className="wc-glare" />}
        </div>
      ) : (
        <div className="wc-face wc-back">
          <img src="/cards/back.svg" alt="" draggable={false} />
          <span className="wc-back-glow" />
          {tilt && <span className="wc-glare" />}
        </div>
      )}
    </div>
  )
}
