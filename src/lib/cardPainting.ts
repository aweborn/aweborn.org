import type { WorldLook } from '@aweborn/shared/world-look'

/**
 * The painting on a world's card (Alex, 2026-12-23): a painted view into the
 * world, in the manner of the printed Origin card (cards/samples/origin-tunnel.jpg):
 * layered, brushy cloud bands swirling around an opening, flat colour, angular
 * shards of light.
 *
 * Through the opening you see the world's interior, painted from its real sky,
 * ground colours, terrain features and how much has been made there
 * (`WorldLook`, mirrored by the server). A world nobody has shaped yet has no
 * look: its card shows a deeper tunnel around a core of its own colour, and
 * its name and colour decide the composition.
 *
 * A Ghost (Dreamt edition) is the same painting seen through mist.
 *
 * Plain 2D canvas, no WebGL, deterministic: the same world always paints the
 * same card, on any device and in the print files (`/card-art.html`).
 */

export interface CardPaintingSpec {
  id: string
  name: string
  color: string
  /** Ghost / Dreamt edition: the painting, veiled in mist. */
  ghost: boolean
  look?: WorldLook | null
  /**
   * The world's card painting from the image model, if it has one (a URL).
   * Shown instead of the built-in painting; if it can't load, the built-in one is painted.
   */
  artUrl?: string | null
}

/** The art window's shape (11 : 9) in the painter's own units. */
const W = 550
const H = 450

type RGB = [number, number, number]

// ── Seeded randomness ───────────────────────────────────────────────

function hash(s: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth value noise in 2D, about −1..1. */
function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const fx = x - xi
  const fy = y - yi
  const v = (ix: number, iy: number) => {
    let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ seed
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
    h ^= h >>> 13
    return ((h >>> 0) / 4294967295) * 2 - 1
  }
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = v(xi, yi) + (v(xi + 1, yi) - v(xi, yi)) * sx
  const b = v(xi, yi + 1) + (v(xi + 1, yi + 1) - v(xi, yi + 1)) * sx
  return a + (b - a) * sy
}

const fbm = (x: number, y: number, seed: number): number => noise(x, y, seed) * 0.65 + noise(x * 2.1, y * 2.1, seed + 17) * 0.35

// ── Colour ──────────────────────────────────────────────────────────

function rgb(hex: string | undefined, fallback: RGB): RGB {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? '')
  if (!m) return fallback
  const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
}

function toHsl([r, g, b]: RGB): RGB {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

function hsl(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255]
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const css = (c: RGB, a = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const WHITE: RGB = [255, 255, 255]
const INK: RGB = [10, 10, 18]

// ── The painting ────────────────────────────────────────────────────

/** Paint `spec` to fill a `width` × `height` canvas (any size; 11 : 9 fills exactly). */
export function paintCard(ctx: CanvasRenderingContext2D, width: number, height: number, spec: CardPaintingSpec): void {
  const seed = hash(`${spec.id}|${spec.name}`)
  const rand = rng(seed)
  const look = spec.look ?? null

  ctx.save()
  // Cover the canvas, keeping the painter's 550 × 450 space centred.
  const k = Math.max(width / W, height / H)
  ctx.translate((width - W * k) / 2, (height - H * k) / 2)
  ctx.scale(k, k)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const base = rgb(spec.color, [139, 143, 168])
  const [hue, sat0] = toHsl(base)
  const sat = clamp(sat0, 0.18, 0.75)
  const glow = hsl(hue, clamp(sat0 + 0.1, 0.35, 0.95), 0.62)
  const cx = W / 2 + (rand() - 0.5) * 36
  const cy = H * 0.49 + (rand() - 0.5) * 18
  // A shaped world opens wide onto its interior; an unshaped one is a deep tunnel around its core.
  const opening = look ? 150 + rand() * 12 : 64 + rand() * 10
  const rings = look ? 4 : 6
  const sx = 1.24
  const sy = 0.9
  // Clouds lean toward the violet dusk of the Origin card, so the world's own colour is the light in them.
  const toDusk = ((265 - hue + 540) % 360) - 180
  const cloudHue = hue + toDusk * (look ? 0.3 : 0.6)
  // The band by the opening warms a little (Origin's rose), toward red whichever way is shorter.
  const warm = ((20 - cloudHue + 540) % 360) - 180 > 0 ? 1 : -1

  ctx.fillStyle = css(INK)
  ctx.fillRect(-W, -H, W * 3, H * 3)

  if (look) paintInterior(ctx, look, cx, cy, opening, seed, rand)
  else paintCore(ctx, glow, cx, cy, opening)

  // Cloud bands, innermost first: each covers everything outside its own wavy edge.
  const twist = rand()
  const edge = (i: number, a: number): number => {
    const r = opening * (1 + i * (look ? 0.3 : 0.52))
    const n = fbm(Math.cos(a) * 1.4 + i * 9.7, Math.sin(a) * 1.4 - i * 4.1, seed + i)
    const fine = noise(Math.cos(a) * 4.6 - i * 3.3, Math.sin(a) * 4.6 + i * 6.1, seed + 90 + i)
    // Torn cloud tongues, all curling the same way round: a slow rise, then a sharp fall back.
    const count = 4 + ((seed >>> (i + 3)) % 3)
    const saw = (((a * count) / (Math.PI * 2) + twist + i * 0.37 + n * 0.16) % 1 + 1) % 1
    const fall = (saw - 0.8) / 0.2
    const tongues = saw < 0.8 ? Math.pow(saw / 0.8, 2.2) : 1 - fall * fall * (3 - 2 * fall)
    return r * (1 + 0.1 * n + 0.035 * fine - 0.15 * tongues)
  }
  const at = (i: number, a: number, t = 0): [number, number] => {
    const r = edge(i, a) + t * (edge(i + 1, a) - edge(i, a))
    return [cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r * sy]
  }
  const STEPS = 240
  for (let i = 0; i < rings; i++) {
    const f = i / (rings - 1)
    // Warm and light by the opening, cool and dark at the rim (the Origin card's rose → violet).
    const band = hsl(cloudHue + warm * (1 - f * 1.6) * 22, sat * (0.6 - f * 0.14), 0.33 - f * 0.2 + (i % 2 ? -0.03 : 0.025))
    ctx.beginPath()
    ctx.rect(-W, -H, W * 3, H * 3)
    for (let s = 0; s <= STEPS; s++) {
      const [x, y] = at(i, (s / STEPS) * Math.PI * 2)
      if (s === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.fillStyle = css(band)
    ctx.fill('evenodd')

    // Rim light on the band's inner edge, in broken dabs.
    for (let d = 0; d < 9; d++) {
      const a0 = rand() * Math.PI * 2
      const span = 0.25 + rand() * 0.6
      ctx.beginPath()
      for (let s = 0; s <= 10; s++) {
        const [x, y] = at(i, a0 + (s / 10) * span, 0.02)
        if (s === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = css(mix(band, i === 0 ? glow : WHITE, i === 0 ? 0.5 : 0.22), 0.55)
      ctx.lineWidth = 1.6 + rand() * 2.2
      ctx.stroke()
    }
    // Brush strokes that follow the band.
    const strokes = look ? 30 : 24
    for (let d = 0; d < strokes; d++) {
      const a0 = rand() * Math.PI * 2
      const span = 0.18 + rand() * 0.5
      const t = 0.14 + rand() * 0.8
      const lighter = rand() < 0.5
      ctx.beginPath()
      for (let s = 0; s <= 8; s++) {
        const [x, y] = at(i, a0 + (s / 8) * span, t)
        if (s === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = css(mix(band, lighter ? WHITE : INK, lighter ? 0.14 : 0.3), 0.3 + rand() * 0.3)
      ctx.lineWidth = 3 + rand() * 9
      ctx.stroke()
    }
  }

  // Light spilling out of the opening.
  const spill = ctx.createRadialGradient(cx, cy, opening * 0.5, cx, cy, opening * 1.9)
  const light = look ? rgb(look.sun, mix(glow, WHITE, 0.4)) : glow
  spill.addColorStop(0, css(light, look ? 0.0 : 0.3))
  spill.addColorStop(0.45, css(light, 0.13))
  spill.addColorStop(1, css(light, 0))
  ctx.globalCompositeOperation = 'screen'
  ctx.fillStyle = spill
  ctx.fillRect(-W, -H, W * 3, H * 3)
  ctx.globalCompositeOperation = 'source-over'

  // Shards of light adrift around the opening.
  const shard = mix(light, WHITE, 0.25)
  for (let d = 0; d < 13; d++) {
    const a = rand() * Math.PI * 2
    const r = opening * (look ? 0.9 + rand() * 0.6 : 1.1 + rand() * 1.6)
    const size = 5 + rand() * 9
    ctx.save()
    ctx.translate(cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r * sy)
    ctx.rotate(rand() * Math.PI)
    ctx.beginPath()
    ctx.moveTo(0, -size)
    ctx.lineTo(size * 0.38, 0)
    ctx.lineTo(0, size * 0.7)
    ctx.lineTo(-size * 0.38, 0)
    ctx.closePath()
    ctx.fillStyle = css(shard, 0.55 + rand() * 0.4)
    ctx.fill()
    ctx.restore()
  }

  // Darkened corners.
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.72)
  vig.addColorStop(0, css(INK, 0))
  vig.addColorStop(1, css(INK, 0.62))
  ctx.fillStyle = vig
  ctx.fillRect(-W, -H, W * 3, H * 3)

  if (spec.ghost) paintMist(ctx, hue, seed, rand)
  ctx.restore()
}

/**
 * A ready-made picture (the world's card painting from the image model) in
 * the art window: cropped to fill, and veiled in the same mist for a Ghost.
 */
export function paintPicture(
  ctx: CanvasRenderingContext2D, width: number, height: number, picture: CanvasImageSource & { width: number; height: number }, spec: CardPaintingSpec,
): void {
  const k = Math.max(width / picture.width, height / picture.height)
  const [w, h] = [picture.width * k, picture.height * k]
  ctx.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h)
  if (!spec.ghost) return
  ctx.save()
  const s = Math.max(width / W, height / H)
  ctx.translate((width - W * s) / 2, (height - H * s) / 2)
  ctx.scale(s, s)
  const seed = hash(`${spec.id}|${spec.name}`)
  paintMist(ctx, toHsl(rgb(spec.color, [139, 143, 168]))[0], seed, rng(seed))
  ctx.restore()
}

/** An unshaped world: a core of its own colour (the Origin card's sun, in the world's hue). */
function paintCore(ctx: CanvasRenderingContext2D, glow: RGB, cx: number, cy: number, r: number): void {
  const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.5)
  halo.addColorStop(0, css(mix(glow, WHITE, 0.2), 0.95))
  halo.addColorStop(0.5, css(glow, 0.5))
  halo.addColorStop(1, css(glow, 0))
  ctx.fillStyle = halo
  ctx.fillRect(cx - r * 2, cy - r * 2, r * 4, r * 4)
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2)
  ctx.fillStyle = css(mix(glow, WHITE, 0.12))
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = css(mix(glow, WHITE, 0.6), 0.9)
  ctx.stroke()
}

/** The world's interior: its sky, sun, ground and what stands on it. */
function paintInterior(
  ctx: CanvasRenderingContext2D, look: WorldLook, cx: number, cy: number, r: number, seed: number, rand: () => number,
): void {
  const zenith = rgb(look.sky?.[0], [74, 111, 176])
  const horizon = rgb(look.sky?.[1], [213, 222, 239])
  const sun = rgb(look.sun, [255, 241, 214])
  const ground = (look.ground?.length ? look.ground : ['#6f8f5a', '#8a7a5c']).map((c) => rgb(c, [111, 143, 90]))
  const has = (f: string) => look.features?.includes(f) ?? false
  const left = cx - r * 1.5
  const right = cx + r * 1.5
  const top = cy - r * 1.15
  const bottom = cy + r * 1.15
  const line = cy + r * 0.12 // the horizon

  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top, right - left, bottom - top)
  ctx.clip()

  const sky = ctx.createLinearGradient(0, top, 0, line)
  sky.addColorStop(0, css(zenith))
  sky.addColorStop(1, css(horizon))
  ctx.fillStyle = sky
  ctx.fillRect(left, top, right - left, bottom - top)

  // Sky brushwork: long flat dabs.
  for (let d = 0; d < 16; d++) {
    const y = top + rand() * (line - top)
    const x = left + rand() * (right - left)
    const t = (y - top) / (line - top)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + 40, y - 5 + rand() * 10, x + 70 + rand() * 60, y + (rand() - 0.5) * 8)
    ctx.strokeStyle = css(mix(mix(zenith, horizon, t), rand() < 0.6 ? WHITE : zenith, 0.22), 0.4)
    ctx.lineWidth = 4 + rand() * 9
    ctx.stroke()
  }

  // The sun, low in the sky.
  const sunX = cx + (rand() - 0.5) * r * 0.9
  const sunY = line - r * (0.3 + rand() * 0.22)
  const halo = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, r * 0.62)
  halo.addColorStop(0, css(sun, 0.7))
  halo.addColorStop(1, css(sun, 0))
  ctx.fillStyle = halo
  ctx.fillRect(left, top, right - left, bottom - top)
  ctx.beginPath()
  ctx.arc(sunX, sunY, r * 0.13, 0, Math.PI * 2)
  ctx.fillStyle = css(mix(sun, WHITE, 0.35))
  ctx.fill()

  // Islands adrift in the sky.
  if (has('floating-island')) {
    for (let d = 0; d < 2; d++) {
      const ix = cx + (d === 0 ? -1 : 1) * r * (0.42 + rand() * 0.3)
      const iy = line - r * (0.42 + rand() * 0.25)
      const iw = r * (0.2 + rand() * 0.12)
      const c = mix(ground[d % ground.length], horizon, 0.3)
      ctx.beginPath()
      ctx.moveTo(ix - iw, iy)
      ctx.quadraticCurveTo(ix, iy - iw * 0.3, ix + iw, iy)
      ctx.lineTo(ix + iw * 0.25, iy + iw * 0.5)
      ctx.lineTo(ix - iw * 0.1, iy + iw * 0.85)
      ctx.lineTo(ix - iw * 0.45, iy + iw * 0.4)
      ctx.closePath()
      ctx.fillStyle = css(mix(c, INK, 0.35))
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(ix - iw, iy)
      ctx.quadraticCurveTo(ix, iy - iw * 0.3, ix + iw, iy)
      ctx.quadraticCurveTo(ix, iy + iw * 0.16, ix - iw, iy)
      ctx.fillStyle = css(c)
      ctx.fill()
    }
  }

  // Ground: four ridges, far to near. Cliffs and plateaus step; hills roll.
  const stepped = has('cliff') || has('plateau')
  const rolling = has('hill') || !stepped
  const ridges = 4
  const things = clamp(Math.round(look.things ?? 0), 0, 6)
  for (let j = 0; j < ridges; j++) {
    const far = 1 - j / (ridges - 1)
    const c = mix(mix(ground[j % ground.length], horizon, far * 0.55), INK, (1 - far) * 0.18)
    const baseY = line + j * r * 0.2
    const amp = r * (0.1 + far * 0.2) * (rolling ? 1 : 0.8)
    const y = (x: number): number => {
      let n = fbm((x - cx) / (r * (0.5 + (1 - far) * 0.5)) + j * 13.3, j * 2.7, seed + j * 31) * 0.5 + 0.5
      if (stepped && j < 3) n = n * 0.35 + (Math.round(n * 3) / 3) * 0.65
      return baseY - amp * n
    }
    ctx.beginPath()
    ctx.moveTo(left, bottom)
    for (let x = left; x <= right + 4; x += 4) ctx.lineTo(x, y(x))
    ctx.lineTo(right, bottom)
    ctx.closePath()
    ctx.fillStyle = css(c)
    ctx.fill()

    // What has been made here stands on the middle ground.
    if (j === 1 || j === 2) {
      const n = j === 1 ? Math.floor(things / 2) : Math.ceil(things / 2)
      for (let d = 0; d < n; d++) {
        const x = cx + (rand() - 0.5) * r * 1.9
        const y0 = y(x) + 3
        const h = r * (0.1 + rand() * 0.16) * (j === 1 ? 0.75 : 1)
        const w = h * (0.18 + rand() * 0.22)
        const lean = (rand() - 0.5) * w
        ctx.beginPath()
        ctx.moveTo(x - w, y0)
        ctx.lineTo(x - w * 0.6 + lean, y0 - h * 0.8)
        ctx.lineTo(x + lean, y0 - h)
        ctx.lineTo(x + w, y0)
        ctx.closePath()
        ctx.fillStyle = css(mix(c, INK, 0.5))
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(x + lean, y0 - h)
        ctx.lineTo(x + w, y0)
        ctx.strokeStyle = css(mix(c, sun, 0.6), 0.8)
        ctx.lineWidth = 1.4
        ctx.stroke()
      }
    }
    // Ground brushwork.
    for (let d = 0; d < 12; d++) {
      const x = left + rand() * (right - left)
      const y0 = y(x) + 4 + rand() * r * 0.2
      ctx.beginPath()
      ctx.moveTo(x, y0)
      ctx.quadraticCurveTo(x + 18, y0 - 3 + rand() * 6, x + 30 + rand() * 40, y0 + (rand() - 0.5) * 6)
      ctx.strokeStyle = css(mix(c, rand() < 0.5 ? WHITE : INK, 0.16), 0.45)
      ctx.lineWidth = 3 + rand() * 6
      ctx.stroke()
    }
    // Water lies between the middle ridges and holds the sky.
    if (j === 2 && has('pond')) {
      const px = cx + (rand() - 0.5) * r * 0.7
      const py = baseY + r * 0.1
      const water = mix(mix(zenith, horizon, 0.55), WHITE, 0.12)
      ctx.beginPath()
      ctx.ellipse(px, py, r * (0.42 + rand() * 0.14), r * 0.065, 0, 0, Math.PI * 2)
      ctx.fillStyle = css(water, 0.92)
      ctx.fill()
      for (let d = 0; d < 4; d++) {
        const wx = px + (rand() - 0.5) * r * 0.5
        const wy = py + (rand() - 0.5) * r * 0.07
        ctx.beginPath()
        ctx.moveTo(wx - 14, wy)
        ctx.lineTo(wx + 14, wy)
        ctx.strokeStyle = css(mix(water, WHITE, 0.6), 0.7)
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }
    // A path winds from the foreground to the hills.
    if (j === ridges - 1 && has('path')) {
      const px = cx + (rand() - 0.5) * r * 0.5
      ctx.beginPath()
      ctx.moveTo(px - r * 0.16, bottom)
      ctx.bezierCurveTo(px + r * 0.25, baseY + r * 0.2, px - r * 0.2, baseY + r * 0.05, px + r * 0.04, baseY - amp * 0.4)
      ctx.bezierCurveTo(px - r * 0.12, baseY + r * 0.05, px + r * 0.4, baseY + r * 0.2, px + r * 0.16, bottom)
      ctx.closePath()
      ctx.fillStyle = css(mix(c, horizon, 0.45), 0.85)
      ctx.fill()
    }
  }
  ctx.restore()
}

/** The Ghost's veil: colour drained, then wisps of mist drifting across. */
function paintMist(ctx: CanvasRenderingContext2D, hue: number, seed: number, rand: () => number): void {
  const pale = hsl(hue, 0.25, 0.8)
  ctx.globalCompositeOperation = 'saturation'
  ctx.fillStyle = 'rgba(128,128,128,0.62)'
  ctx.fillRect(-W, -H, W * 3, H * 3)
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = css(mix(pale, INK, 0.55), 0.3)
  ctx.fillRect(-W, -H, W * 3, H * 3)

  // Wisps: soft dabs strung along slow curves.
  ctx.globalCompositeOperation = 'screen'
  for (let w = 0; w < 7; w++) {
    const y0 = H * (0.08 + rand() * 0.84)
    const drift = (rand() - 0.5) * 90
    const size = 26 + rand() * 40
    const strength = 0.05 + rand() * 0.06
    const from = -60 + rand() * W * 0.4
    const to = from + W * (0.45 + rand() * 0.6)
    for (let x = from; x < to; x += size * 0.45) {
      const t = (x - from) / (to - from)
      const y = y0 + drift * t + noise(x / 90, w * 3.1, seed) * 26
      const fade = Math.sin(t * Math.PI)
      const g = ctx.createRadialGradient(x, y, 0, x, y, size)
      g.addColorStop(0, css(pale, strength * fade * 2.2))
      g.addColorStop(1, css(pale, 0))
      ctx.fillStyle = g
      ctx.fillRect(x - size, y - size * 0.6, size * 2, size * 1.2)
    }
  }
  ctx.globalCompositeOperation = 'source-over'
}
