import { create } from 'zustand'
import type { Blueprint } from '@aweborn/shared/blueprint'

/**
 * Ghost preview (Phase 07): the current planner blueprint for the world
 * you're in. Local only: the voxel terrain is generated in the browser from
 * the blueprint (deterministic, chunk by chunk around the player; see
 * worldVoxels.ts) and is walkable; assets show as wireframes until
 * manifested. Nothing here is written to the World CRDT.
 */
interface PlannerState {
  worldId: string | null
  blueprint: Blueprint | null
  /** Hide the ghost without losing the plan */
  visible: boolean
  /** The player's own conversation in this world, if they have one (PlannerPanel keeps it current). The record
   *  of how the world was made (MakingOfPanel) uses it to tell which conversation can be gone on with. */
  sessionId: string | null
  /** Words to put in the planner's input the next time it opens (an answer picked in the record). Not sent: a turn costs mana. */
  draft: string | null
  setBlueprint(worldId: string, bp: Blueprint | null): void
  setVisible(v: boolean): void
  clear(): void
}

export const usePlannerStore = create<PlannerState>((set) => ({
  worldId: null,
  blueprint: null,
  visible: true,
  sessionId: null,
  draft: null,
  setBlueprint(worldId, bp) {
    set({ worldId, blueprint: bp })
  },
  setVisible(visible) {
    set({ visible })
  },
  clear() {
    set({ worldId: null, blueprint: null })
  },
}))
