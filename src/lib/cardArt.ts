import { paintCard, type CardPaintingSpec } from './cardPainting'

/**
 * Card art for World Index cards (Phase 08B; repainted 2026-12-23).
 *
 * Every card's art window holds a painting of its world (lib/cardPainting.ts),
 * drawn on a plain 2D canvas. Until 2026-12-23 this was a live WebGL
 * mini-render of the world's orb (a wireframe sphere for Ghosts); Alex asked
 * for an artistic rendition of the world in the printed Origin card's style
 * instead. A painting is still, costs no GPU, and needs no WebGL.
 *
 * Paintings are queued and drawn a few per frame, so opening an index of
 * hundreds of cards never blocks a frame.
 */

export type { CardPaintingSpec }

/** Backing size of the art window (11 : 9, as on the printed card): the grid's small cards, and the detail view / reveal. */
export const ART_SMALL = { w: 330, h: 270 } as const
export const ART_LARGE = { w: 660, h: 540 } as const

/** Origin's card carries its own painting: the printed card's art (cards/samples/origin-tunnel.jpg). */
export const ORIGIN_ART_URL = '/cards/origin-art.webp'

/** What decides a painting: repaint only when this changes. */
export const paintingKey = (s: CardPaintingSpec): string =>
  `${s.id}|${s.name}|${s.color}|${s.ghost ? 1 : 0}|${s.look ? JSON.stringify(s.look) : ''}`

const PAINTS_PER_FRAME = 2
const queue = new Map<HTMLCanvasElement, CardPaintingSpec>()
let raf = 0

function tick(): void {
  raf = 0
  let n = 0
  for (const [canvas, spec] of queue) {
    if (n++ >= PAINTS_PER_FRAME) break
    queue.delete(canvas)
    const ctx = canvas.getContext('2d')
    if (ctx) paintCard(ctx, canvas.width, canvas.height, spec)
  }
  if (queue.size > 0) raf = requestAnimationFrame(tick)
}

/** Queue a painting onto `canvas` (deduped per canvas: the latest request wins). */
export function requestPainting(canvas: HTMLCanvasElement, spec: CardPaintingSpec): void {
  queue.set(canvas, spec)
  if (!raf) raf = requestAnimationFrame(tick)
}

export function cancelPainting(canvas: HTMLCanvasElement): void {
  queue.delete(canvas)
}

/**
 * One-off painting at print size (e.g. 1100 × 900 for the card's art window at
 * ~600 dpi) for the print files (`/card-art.html`). Null without a 2D canvas.
 */
export function renderCardArtImage(spec: CardPaintingSpec, width: number, height: number): HTMLCanvasElement | null {
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = out.getContext('2d')
  if (!ctx) return null
  paintCard(ctx, width, height, spec)
  return out
}
