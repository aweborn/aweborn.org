import type { Tool } from '@aweborn/shared/progress'
import { TOOL_CHAPTER } from '@aweborn/shared/progress'
import { useProgressStore } from '../stores/progressStore'

/** True while the ladder hasn't reached this tool (Phase 11). No progress → not locked, as in `toolLockNow`. */
export function useToolLocked(tool: Tool): boolean {
  return useProgressStore((s) => (s.view ? s.view.chapter < TOOL_CHAPTER[tool] : false))
}

/**
 * A small lock on a tool's button while the tool is locked. The button still works: a tap
 * opens Your journey, which says what unlocks it (sheetStore).
 */
export function LockMark({ tool }: { tool: Tool }) {
  const locked = useToolLocked(tool)
  if (!locked) return null
  return (
    <span className="tool-lock" data-tool={tool}>
      <span aria-hidden="true">🔒</span>
      <span className="visually-hidden"> (locked)</span>
    </span>
  )
}
