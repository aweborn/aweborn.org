/**
 * Inside Origin (Phase 11, slice 1): which of its fixed places the player stands at, and
 * whether they are talking to the Wellkeeper. Written by the interior loop (Scene), read by
 * the labels in the world and the Wellkeeper's sheet.
 */
import { create } from 'zustand'
import type { OriginFixtureId } from '@aweborn/shared/origin-interior'

interface OriginState {
  /** The place within reach right now (null: none, or not in Origin). */
  near: OriginFixtureId | null
  /** The Wellkeeper's sheet is open. */
  talking: boolean
  setNear: (near: OriginFixtureId | null) => void
  setTalking: (talking: boolean) => void
}

export const useOriginStore = create<OriginState>((set, get) => ({
  near: null,
  talking: false,
  // Called every frame: only a change is a store write
  setNear: (near) => {
    if (get().near === near) return
    // Walking away from the Wellkeeper ends the talk
    set(near === 'wellkeeper' ? { near } : { near, talking: false })
  },
  setTalking: (talking) => set({ talking }),
}))
