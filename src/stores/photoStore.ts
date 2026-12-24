import { create } from 'zustand'
import type { Shot } from '../lib/photo'

/**
 * Photo mode (Rough Draft M6b): frame a shot to save.
 *
 * The shot being previewed lives in memory only (an object URL) and never
 * leaves the device unless the player saves or shares it. Photos don't go on
 * cards (Alex, 2026-12-23): a card carries the world's painting.
 */

interface PhotoState {
  /** Composing: controls hidden, the frame shown. */
  composing: boolean
  /** Name the shot after this world instead of the one you're in. */
  forWorldId: string | null
  /** The shot being looked at (preview), if any. */
  preview: Shot | null
  open: (forWorldId?: string | null) => void
  close: () => void
  setPreview: (shot: Shot | null) => void
}

export const usePhotoStore = create<PhotoState>((set, get) => ({
  composing: false,
  forWorldId: null,
  preview: null,
  open: (forWorldId = null) => set({ composing: true, forWorldId, preview: null }),
  close: () => {
    const { preview } = get()
    if (preview) URL.revokeObjectURL(preview.url)
    set({ composing: false, preview: null, forWorldId: null })
  },
  setPreview: (shot) => {
    const { preview } = get()
    if (preview && preview !== shot) URL.revokeObjectURL(preview.url)
    set({ preview: shot })
  },
}))
