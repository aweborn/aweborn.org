/**
 * A guided first use of each making tool (Phase 11; `shared/guides.ts`): which guides this
 * browser has begun and ended, and the step in hand.
 *
 * A guide begins when a teacher in Firstlight shows its tool (TeacherSheet) and ends when the
 * tool has been used once or the player says they know it. Which are begun and ended is kept
 * in this browser's local storage, so a reload (saving a player can be one) carries on where
 * it was; nothing of it is sent anywhere. The step itself is worked out by `systems/guides.ts`
 * from the ladder and from where the player is; this store holds it for what draws it.
 */
import { create } from 'zustand'
import { GUIDE_TOOLS, type GuideState, type GuideStepId, type GuideTool } from '@aweborn/shared/guides'

const KEY = 'aweborn.guides'

function read(): { begun: GuideTool[]; ended: GuideTool[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { begun?: unknown; ended?: unknown } | null
    const list = (v: unknown) => (Array.isArray(v) ? GUIDE_TOOLS.filter((t) => v.includes(t)) : [])
    return { begun: list(raw?.begun), ended: list(raw?.ended) }
  } catch {
    return { begun: [], ended: [] }
  }
}
function write(begun: GuideTool[], ended: GuideTool[]): void {
  try { localStorage.setItem(KEY, JSON.stringify({ begun, ended })) } catch { /* private mode: the guide lasts for this page */ }
}

interface GuideStore {
  begun: GuideTool[]
  ended: GuideTool[]
  /** The guide and step in hand; null when there is none (none begun, all ended, or no ladder to read). */
  tool: GuideTool | null
  step: GuideStepId | null
  /** Where the player is, as the step's words need it. */
  where: GuideState['where']
  hasWorld: boolean
  /** The world of their own a step can take them to: the newest one they planted. */
  home: { id: string; name: string } | null
  /** A guide ended in this page by its tool being used: the card says so once. */
  finished: GuideTool | null
  /** Create has something being made right now (CreatePanel says so). */
  making: boolean
  begin: (tool: GuideTool) => void
  /** End a guide: the tool was used, or the player knows it already. */
  end: (tool: GuideTool) => void
  setMaking: (making: boolean) => void
  setFinished: (finished: GuideTool | null) => void
}

export const useGuideStore = create<GuideStore>((set, get) => ({
  ...read(),
  tool: null,
  step: null,
  where: 'space',
  hasWorld: false,
  home: null,
  finished: null,
  making: false,
  begin: (tool) => {
    // Begun again (a teacher's "Guide me"): it is no longer ended
    const begun = get().begun.includes(tool) ? get().begun : [...get().begun, tool]
    const ended = get().ended.filter((t) => t !== tool)
    write(begun, ended)
    set({ begun, ended })
  },
  end: (tool) => {
    if (get().ended.includes(tool)) return
    const ended = [...get().ended, tool]
    write(get().begun, ended)
    set({ ended })
  },
  setMaking: (making) => { if (making !== get().making) set({ making }) },
  setFinished: (finished) => set({ finished }),
}))

/** Is this tool's guide running (begun and not ended)? */
export function guideRunning(tool: string): boolean {
  const s = useGuideStore.getState()
  return (s.begun as string[]).includes(tool) && !(s.ended as string[]).includes(tool)
}
