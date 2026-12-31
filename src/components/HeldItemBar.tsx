import {
  useHeldItemStore,
  useSnapStore,
  triggerHeldAdjust,
  triggerHeldRecolor,
  triggerPlaceHeld,
  triggerCarryToggle,
} from '../stores/heldItemStore'
import { useUniverseStore } from '../stores/universeStore'
import { useWorldStore } from '../stores/worldStore'
import { useKeybindingStore, keyCapLabel } from '../stores/keybindingStore'
import { openLife } from '../stores/lifeStore'
import { openMadeFrom } from '../stores/madeFromStore'
import { SOUND_COLORS } from '../lib/soundKinds'

/**
 * Held-item HUD bar: shows the item currently in your hand (from the Library)
 * or the world object you're carrying (GRAB / G), with quick controls to
 * rotate (⟲ / ⟳), resize (− / +), recolor, duplicate (⧉), delete (🗑), place, or put it away (×).
 * Carried models also get ✦: bring it to life (Phase 07 Life & minds, LifePanel).
 * Carried sounds get ✦ too: see the words they were made from (read-only, MadeFromPanel).
 */
export function HeldItemBar() {
  const activeWorldId = useUniverseStore((s) => s.activeWorldId)
  const item = useHeldItemStore((s) => s.item)
  const carryingId = useHeldItemStore((s) => s.carryingId)
  const clear = useHeldItemStore((s) => s.clear)
  const carriedObj = useWorldStore((s) => (carryingId ? s.objects.get(carryingId) : undefined))
  const worldColor = useWorldStore((s) => s.meta?.color ?? '#6b3fa0')
  const placeCode = useKeybindingStore((s) => s.bindings.placeHeld ?? null)
  const carryCode = useKeybindingStore((s) => s.bindings.carry ?? null)
  const layout = useKeybindingStore((s) => s.layout)
  const snapCode = useKeybindingStore((s) => s.bindings.snapToggle ?? null)
  const snap = useSnapStore((s) => s.snap)
  const toggleSnap = useSnapStore((s) => s.toggle)
  // The Snap switch: on, things rest on the grid; off, where you let go (not for dig / fill, which are cells)
  const snapBtn = (
    <button
      id="held-snap-btn"
      type="button"
      className={`held-tool-btn held-snap-btn${snap ? ' is-on' : ''}`}
      onClick={toggleSnap}
      aria-pressed={snap}
      aria-label="Snap to grid"
      title={`Snap to grid: ${snap ? 'on' : 'off'} (${keyCapLabel(snapCode, layout)})`}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5.5 1v14M10.5 1v14M1 5.5h14M1 10.5h14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
    </button>
  )

  if (!activeWorldId || (!item && !carryingId)) return null

  if (carryingId) {
    // Pictures, sounds and signs don't take a colour
    const canRecolor = carriedObj && carriedObj.type !== 'model' && carriedObj.type !== 'sound' && carriedObj.type !== 'picture' && carriedObj.type !== 'sign'
    const currentColor = carriedObj?.color ?? worldColor
    return (
      <div id="held-item-bar" className="held-item-bar" role="region" aria-label="Carried object controls">
        <span className="held-item-badge">✋</span>
        <div className="held-item-tools" role="group" aria-label="Adjust carried object">
          {snapBtn}
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('rotLeft')} aria-label="Rotate left" title="Rotate left (Z)">⟲</button>
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('rotRight')} aria-label="Rotate right" title="Rotate right (X)">⟳</button>
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('shrink')} aria-label="Shrink" title="Shrink (-)">−</button>
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('grow')} aria-label="Grow" title="Grow (=)">+</button>
          {canRecolor && (
            <label className="held-color-btn" title="Change color">
              <input
                type="color"
                aria-label="Change object color"
                value={/^#[0-9a-f]{6}$/i.test(currentColor) ? currentColor : '#6b3fa0'}
                onChange={(e) => triggerHeldRecolor(e.target.value)}
              />
              <span className="held-color-dot" style={{ background: currentColor }} aria-hidden="true" />
            </label>
          )}
          {carriedObj?.type === 'model' && (
            <button
              id="held-life-btn"
              type="button"
              className="held-tool-btn held-tool-btn--life"
              onClick={() => openLife(carryingId)}
              aria-label="Bring it to life"
              title="Bring it to life: breathe, roam, animate, give it a mind"
            >
              ✦
            </button>
          )}
          {carriedObj?.type === 'sound' && (
            <button
              id="held-made-from-btn"
              type="button"
              className="held-tool-btn held-tool-btn--life"
              onClick={() => openMadeFrom(carryingId)}
              aria-label="See what it was made from"
              title="See the words it was made from"
            >
              ✦
            </button>
          )}
          <button
            id="held-duplicate-btn"
            type="button"
            className="held-tool-btn"
            onClick={() => triggerHeldAdjust('duplicate')}
            aria-label="Duplicate object"
            title="Stamp a copy here"
          >
            ⧉
          </button>
          <button
            id="held-delete-btn"
            type="button"
            className="held-tool-btn held-tool-btn--danger"
            onClick={() => triggerHeldAdjust('delete')}
            aria-label="Delete object"
            title="Delete object (Backspace / Delete)"
          >
            🗑
          </button>
        </div>
        <button id="held-drop-btn" type="button" className="held-place-btn" onClick={triggerCarryToggle}>
          Drop <kbd>{keyCapLabel(carryCode, layout)}</kbd>
        </button>
      </div>
    )
  }

  if (!item) return null

  const label =
    item.kind === 'block'
      ? item.block.name
      : item.kind === 'shape'
        ? `${item.shape.name} (${item.size}m)`
        : item.kind === 'terrain'
          ? item.op === 'dig' ? 'Dig the ground' : `Fill with ${item.name}`
          : item.prompt

  const swatchColor =
    item.kind === 'block' ? item.block.color
      : item.kind === 'shape' ? item.color
        : item.kind === 'terrain' ? (item.op === 'dig' ? '#ff6b7a' : item.color)
          : item.kind === 'sound' ? SOUND_COLORS[item.media]
            : '#9fe8ff'
  const action = item.kind === 'terrain' ? (item.op === 'dig' ? 'Dig' : 'Fill') : 'Place'

  return (
    <div id="held-item-bar" className="held-item-bar" role="region" aria-label="Item in hand">
      <span className="held-item-swatch" style={{ background: swatchColor }} aria-hidden="true" />
      <span className="held-item-name" title={label}>{label}</span>
      {item.kind !== 'terrain' && item.kind !== 'shape' && item.kind !== 'model' && snapBtn}
      {(item.kind === 'shape' || item.kind === 'model') && (
        <div className="held-item-tools" role="group" aria-label="Adjust held item">
          {snapBtn}
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('rotLeft')} aria-label="Rotate left" title="Rotate left (Z)">⟲</button>
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('rotRight')} aria-label="Rotate right" title="Rotate right (X)">⟳</button>
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('shrink')} aria-label="Shrink" title="Shrink (-)">−</button>
          <button type="button" className="held-tool-btn" onClick={() => triggerHeldAdjust('grow')} aria-label="Grow" title="Grow (=)">+</button>
        </div>
      )}
      <button id="held-place-btn" type="button" className="held-place-btn" onClick={triggerPlaceHeld}>
        {action} <kbd>{keyCapLabel(placeCode, layout)}</kbd>
      </button>
      <button
        id="held-clear-btn"
        type="button"
        className="held-clear-btn"
        onClick={clear}
        aria-label="Put away held item"
        title="Put away"
      >
        ×
      </button>
    </div>
  )
}
