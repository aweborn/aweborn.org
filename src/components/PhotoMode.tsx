import { useEffect, useRef, useState } from 'react'
import { usePhotoStore } from '../stores/photoStore'
import { useUniverseStore } from '../stores/universeStore'
import { useWorldIndexStore } from '../stores/worldIndexStore'
import { keyCapLabel, matchesBinding, useKeybindingStore } from '../stores/keybindingStore'
import { warpSystem } from '../systems/WarpSystem'
import { inputManager } from '../systems/InputManager'
import { captureFrame, saveWholeScreen, shareOrSave } from '../lib/photo'

/**
 * Photo mode (Rough Draft M6b): the in-game snapshot tool.
 *
 * Controls hide, an 11:9 frame sits over the scene, and the player keeps
 * flying or walking to compose. The shutter crops exactly that frame
 * (lib/photo.ts). The preview offers Save and Retake.
 *
 * A photo is a keepsake, not card art: until 2026-12-23 a shot could go on a
 * printed card ("Use on a card"); Alex ended that, and every card now carries
 * the world's painting (lib/cardPainting.ts).
 *
 * Which world it's of (for the title and file name): the one you're inside,
 * else the one you're locked on to.
 *
 * Open: ••• More → Photo mode (touch), the gear panel or key 5 (desktop).
 */

function isTypingTarget(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}

function photoWorld(forWorldId: string | null): { id: string; name: string } | null {
  const u = useUniverseStore.getState()
  const id = forWorldId ?? u.activeWorldId ?? warpSystem.getState().lockedTarget?.id ?? null
  if (!id) return null
  const name = u.worlds.get(id)?.name ?? useWorldIndexStore.getState().entries.get(id)?.world?.name ?? 'A world'
  return { id, name }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'world'

export function PhotoMode() {
  const composing = usePhotoStore((s) => s.composing)
  const preview = usePhotoStore((s) => s.preview)
  const forWorldId = usePhotoStore((s) => s.forWorldId)
  const frameRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [flash, setFlash] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const key = useKeybindingStore((s) => s.bindings.photoMode)
  const layout = useKeybindingStore((s) => s.layout)
  const keyLabel = key ? keyCapLabel(key, layout) : null

  // Toggle key (5) and Esc. Capture phase, so Esc leaves photo mode without also dropping a warp lock.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      const st = usePhotoStore.getState()
      if (st.composing && !st.preview && e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        st.close()
        return
      }
      if (!matchesBinding(e, 'photoMode') || e.repeat) return
      if (!st.composing && document.querySelector('dialog[open]')) return
      e.preventDefault()
      if (st.composing) st.close()
      else st.open()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Hide every control while composing (CSS: body.photo-mode)
  useEffect(() => {
    document.body.classList.toggle('photo-mode', composing)
    if (composing) setError(null)
    return () => document.body.classList.remove('photo-mode')
  }, [composing])

  // Preview → modal dialog (the game's input pauses meanwhile)
  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (preview && !d.open) {
      d.showModal()
      inputManager.setEnabled(false)
    } else if (!preview && d.open) {
      d.close()
    }
  }, [preview])

  if (!composing) return null

  const shoot = async () => {
    const frame = frameRef.current?.getBoundingClientRect()
    if (!frame) return
    setFlash((n) => n + 1)
    const shot = await captureFrame(frame)
    if (!shot) {
      setError('That photo didn\u2019t work. Try again.')
      return
    }
    const w = photoWorld(forWorldId)
    usePhotoStore.getState().setPreview({
      ...shot,
      url: URL.createObjectURL(shot.blob),
      at: Date.now(),
      worldId: w?.id ?? null,
      worldName: w?.name ?? null,
    })
  }

  const subject = photoWorld(forWorldId)
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

  return (
    <div id="photo-mode" className="pm">
      <p className="pm-top">
        <span className="pm-top-kicker">Photo mode</span>
        <span className="pm-top-world">{subject ? subject.name : 'Frame anything'}</span>
      </p>

      <div className="pm-stage">
        <div ref={frameRef} className="pm-frame" aria-hidden="true">
          <span className="pm-corner pm-corner--tl" />
          <span className="pm-corner pm-corner--tr" />
          <span className="pm-corner pm-corner--bl" />
          <span className="pm-corner pm-corner--br" />
          {flash > 0 && <span key={flash} className="pm-flash" />}
        </div>
      </div>

      <div className="pm-bar">
        <button type="button" id="pm-close" className="pm-btn" onClick={() => usePhotoStore.getState().close()} aria-label="Leave photo mode">
          ×
        </button>
        <button type="button" id="pm-shutter" className="pm-shutter" onClick={() => void shoot()} aria-label="Take photo">
          <span className="pm-shutter-core" />
        </button>
        <button type="button" id="pm-whole" className="pm-btn pm-btn--text" onClick={saveWholeScreen}>
          Whole screen
        </button>
      </div>
      <p className="pm-hint" role="status" aria-live="polite">
        {error ??
          (touch
            ? 'Drag to look around · pinch to zoom'
            : `Fly or walk as usual to frame it · Esc${keyLabel ? ` or ${keyLabel}` : ''} to leave`)}
      </p>

      <dialog
        ref={dialogRef}
        id="pm-preview"
        className="pa-dialog pm-preview"
        aria-labelledby="pm-preview-title"
        onClose={() => {
          inputManager.setEnabled(true)
          // Esc / close = back to framing
          if (usePhotoStore.getState().preview) usePhotoStore.getState().setPreview(null)
        }}
      >
        {preview && (
          <div className="pa-panel pm-preview-panel">
            <h2 id="pm-preview-title" className="pm-preview-title">
              {preview.worldName ? `Your photo of ${preview.worldName}` : 'Your photo'}
            </h2>
            <div className="pm-preview-card">
              <img className="pm-preview-img" src={preview.url} alt="" width={preview.width} height={preview.height} />
            </div>
            <p className="pm-preview-note">Save it to keep it.</p>
            <div className="pm-preview-actions">
              <button
                type="button"
                id="pm-save"
                className="pa-btn pa-btn--primary"
                onClick={() => shareOrSave(preview.blob, `aweborn-${slug(preview.worldName ?? 'photo')}`)}
              >
                Save
              </button>
              <button type="button" id="pm-retake" className="pa-btn pa-btn--ghost" onClick={() => dialogRef.current?.close()}>
                Retake
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  )
}
