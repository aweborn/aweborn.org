/**
 * Which "make" sheet is open: Library, Create, Plan, Game (inside worlds; Game is
 * for the world's creator and builders) or Plant a world (space). One at a time: on a phone they share the same
 * sheet slot, and on desktop Library and Plan sat in the same spot anyway.
 *
 * The touch dock (TouchDock) opens them; each panel reads its own flag
 * with `useSheet(name)`, which works like `useState` did before
 * (2026-10-22, dock + Make sheet, docs/mobile-ui/SPEC.md).
 */
import { useCallback } from 'react'
import { create } from 'zustand'
import { CLOSED_WORLD_NOTICE, closedToMe } from '../lib/worldActor'
import { useChatStore } from './chatStore'
import { showLock, toolLockNow } from './progressStore'
import { useTutorialStore } from './tutorialStore'
import { TOOLS, type Tool } from '@aweborn/shared/progress'

export type SheetName = 'library' | 'create' | 'plan' | 'plant' | 'game' | 'more' | 'mana'
type Next = boolean | ((open: boolean) => boolean)

/** The sheets that make or place things in the world the player stands in. */
const MAKE_SHEETS: ReadonlySet<SheetName> = new Set(['library', 'create', 'plan', 'game', 'plant'])

interface SheetState {
  sheet: SheetName | null
  setSheet: (name: SheetName, next: Next) => void
  close: () => void
}

export const useSheetStore = create<SheetState>((set, get) => ({
  sheet: null,
  setSheet: (name, next) => {
    const isOpen = get().sheet === name
    const open = typeof next === 'function' ? next(isOpen) : next
    // A closed world (Origin, Phase 11) is not made in, except by its builders: say so instead of
    // opening a sheet whose every result the server would take back (and spending mana on it)
    // The one exception is Firstlight's block: a learner at that step picks it from the Library (slice 3)
    const practice = name === 'library' && useTutorialStore.getState().step === 'place'
    // Locked until the ladder reaches it (Phase 11): Your journey opens and says what unlocks it. Before the
    // closed-world notice, so a locked tool tapped inside Origin still names its teacher, who stands right there
    if (open && (TOOLS as readonly string[]).includes(name) && toolLockNow(name as Tool)) {
      showLock(name as Tool)
      return
    }
    if (open && MAKE_SHEETS.has(name) && closedToMe() && !practice) {
      useChatStore.getState().showNotice(CLOSED_WORLD_NOTICE)
      return
    }
    if (open) set({ sheet: name })
    else if (isOpen) set({ sheet: null })
  },
  close: () => set({ sheet: null }),
}))

/** `[open, setOpen]` for one sheet, a drop-in for `useState(false)`. */
export function useSheet(name: SheetName) {
  const open = useSheetStore((s) => s.sheet === name)
  const setOpen = useCallback((next: Next) => useSheetStore.getState().setSheet(name, next), [name])
  return [open, setOpen] as const
}
