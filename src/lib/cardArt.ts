import { paintCard, paintPicture, type CardPaintingSpec } from './cardPainting'
import { AUTH_URL } from './player'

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
  `${s.id}|${s.name}|${s.color}|${s.ghost ? 1 : 0}|${s.look ? JSON.stringify(s.look) : ''}|${s.artUrl ?? ''}`

/** Where a world's model-made card painting is served from. */
export const cardArtUrl = (file: string | null | undefined): string | null => (file ? `${AUTH_URL}/assets/${file}` : null)

/** Model-made paintings, loaded once each. A failed load resolves to null: the built-in painting is used. */
const pictures = new Map<string, Promise<HTMLImageElement | null>>()
function loadPicture(url: string): Promise<HTMLImageElement | null> {
  let p = pictures.get(url)
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image()
      img.crossOrigin = 'anonymous' // the print page reads the canvas back
      img.onload = () => resolve(img)
      img.onerror = () => {
        pictures.delete(url) // try again next time (it may have been a blip)
        resolve(null)
      }
      img.src = url
    })
    pictures.set(url, p)
  }
  return p
}

/** Paint `spec` now: its model-made picture if it has one and it loads, else the built-in painting. */
export async function paintInto(canvas: HTMLCanvasElement, spec: CardPaintingSpec): Promise<'picture' | 'painter' | null> {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const picture = spec.artUrl ? await loadPicture(spec.artUrl) : null
  if (picture) {
    try {
      paintPicture(ctx, canvas.width, canvas.height, picture, spec)
      return 'picture'
    } catch {
      /* fall through to the painter */
    }
  }
  paintCard(ctx, canvas.width, canvas.height, spec)
  return 'painter'
}

const PAINTS_PER_FRAME = 2
const queue = new Map<HTMLCanvasElement, CardPaintingSpec>()
/** What each canvas was last asked to show, so a picture that loads late never lands on a card that has moved on. */
const latest = new WeakMap<HTMLCanvasElement, CardPaintingSpec>()
let raf = 0

function tick(): void {
  raf = 0
  let n = 0
  for (const [canvas, spec] of queue) {
    if (n++ >= PAINTS_PER_FRAME) break
    queue.delete(canvas)
    if (spec.artUrl) {
      // The built-in painting shows at once; the picture replaces it when it has loaded
      const ctx = canvas.getContext('2d')
      if (ctx) paintCard(ctx, canvas.width, canvas.height, spec)
      latest.set(canvas, spec)
      void loadPicture(spec.artUrl).then((picture) => {
        if (!picture || latest.get(canvas) !== spec || !ctx) return
        paintPicture(ctx, canvas.width, canvas.height, picture, spec)
      })
    } else {
      latest.delete(canvas)
      const ctx = canvas.getContext('2d')
      if (ctx) paintCard(ctx, canvas.width, canvas.height, spec)
    }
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
  latest.delete(canvas)
}

/**
 * One-off painting at print size (e.g. 1100 × 900 for the card's art window at
 * ~600 dpi) for the print files (`/card-art.html`). Null without a 2D canvas.
 */
export async function renderCardArtImage(spec: CardPaintingSpec, width: number, height: number): Promise<{ canvas: HTMLCanvasElement; from: 'picture' | 'painter' } | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const from = await paintInto(canvas, spec)
  return from ? { canvas, from } : null
}
