/**
 * The required tutorial (Phase 11, slice 3): which step the player is on, and the practice
 * blocks they have set down on their own plot in Firstlight.
 *
 * The step is worked out by `systems/firstlight.ts` from the ladder (progressStore) and from
 * where the player stands; this store only holds it for the things that draw it.
 *
 * A practice block is this player's alone and lives only in this page (Q4: what a learner
 * places is their own and is thrown away). Origin's world record is never written.
 */
import { create } from 'zustand'
import type { Spot, TutorialStep } from '@aweborn/shared/firstlight'

export interface PracticeBlock { id: string; x: number; y: number; z: number; color: string }

interface TutorialState {
  /** The step in hand; null when there is no tutorial to do (done, or no progress to read). */
  step: TutorialStep | null
  /** This player's plot in Firstlight; null until the player is known. */
  plot: Spot | null
  practice: PracticeBlock[]
  /** The required set was finished in this page, by flying: the card says goodbye once. */
  finished: boolean
  /** The world in which "Stay here" was tapped on the card that offers Origin: it keeps quiet there for this page. */
  stayIn: string | null
  setStayIn: (worldId: string | null) => void
  setFinished: (finished: boolean) => void
  setStep: (step: TutorialStep | null) => void
  setPlot: (plot: Spot | null) => void
  addPractice: (b: Omit<PracticeBlock, 'id'>) => string
}

/** A learner's plot holds a handful of blocks; older ones go as new ones come. */
const MAX_PRACTICE = 24

export const useTutorialStore = create<TutorialState>((set, get) => ({
  step: null,
  plot: null,
  practice: [],
  finished: false,
  stayIn: null,
  setStayIn: (stayIn) => set({ stayIn }),
  setFinished: (finished) => set({ finished }),
  setStep: (step) => { if (step !== get().step) set({ step }) },
  setPlot: (plot) => { if (plot?.x !== get().plot?.x || plot?.z !== get().plot?.z) set({ plot }) },
  addPractice: (b) => {
    const id = `practice-${Date.now().toString(36)}-${get().practice.length}`
    set((s) => ({ practice: [...s.practice, { ...b, id }].slice(-MAX_PRACTICE) }))
    return id
  },
}))
