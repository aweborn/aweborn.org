import { useKeybindingStore, keyCapLabel } from '../stores/keybindingStore'

/** A step's line with the player's own keys in it. */
export function useGuideLine(): (line: string) => string {
  const bindings = useKeybindingStore((s) => s.bindings)
  const layout = useKeybindingStore((s) => s.layout)
  return (line) => line.replace(/\{(\w+)\}/g, (_, id: string) => keyCapLabel(bindings[id] ?? null, layout))
}
