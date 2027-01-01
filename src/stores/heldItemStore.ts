/**
 * Held item in hand (Minecraft-style building): selecting a Block, Shape, or
 * Made model in the Library equips it into your hand and closes the sheet so
 * you can walk/turn, see a live placement preview in front of you, and tap
 * PLACE (or press V) repeatedly to place it strategically.
 *
 * Sounds from the Library's Sounds shelf go in your hand the same way: PLACE
 * sets down another orb carrying that sound and the words it was made from.
 *
 * Also tracks whether the player is currently carrying an existing world object
 * (`carryingId`), so the touch HUD and held-item bar stay in sync.
 */
import { create } from 'zustand'
import { snapBlockToGrid, snapSpanToGrid, snapToCell, snapTurnStep, stackedY, type LibraryBlock } from '@aweborn/shared/library'
import { CHUNK, cellAt } from '@aweborn/shared/voxel'
import { aimedCell, cellHoldsBody } from '@aweborn/shared/aim-block'
import { PLAYER_HEIGHT, PLAYER_RADIUS } from '@aweborn/shared/sim/interior'
import { editKey } from '@aweborn/shared/terrain-edits'
import { editTerrainCell, placeBlock, placeMedia, placeModel, placeShape, useWorldStore } from './worldStore'
import { getChunk, placeOnTerrain } from './worldVoxels'
import { useUniverseStore } from './universeStore'
import { interiorController } from '../systems/InteriorController'
import type { SoundMedia } from '../lib/soundKinds'
import { adoptWhenPlaced } from '../lib/minds'
import { useChatStore } from './chatStore'
import { inBounds, stageOf, type Game } from '@aweborn/shared/game'
import { MATCH_BUILD_KIND_NOTICE, MATCH_BUILD_NOTICE, MATCH_BUILD_OUTSIDE_NOTICE, TERRAIN_LOCK_NOTICE, canBuildInMatch } from '@aweborn/shared/arena'
import { matchLocksCell } from '../lib/arenaCopy'
import { matchGame, sendMatch, useMatchStore } from '../lib/match'
import { CLOSED_WORLD_NOTICE, closedToMe, ownsCurrentWorld } from '../lib/worldActor'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import { onPlot } from '@aweborn/shared/firstlight'
import { useTutorialStore } from './tutorialStore'
import { progress } from './progressStore'

export type HeldItem =
  | { kind: 'block'; block: LibraryBlock }
  | { kind: 'shape'; shape: { id: string; name: string }; color: string; size: number; rotY: number }
  /** A made model; from the Minds shelf it also carries a saved mind, given to each one placed (2026-11-06). */
  | { kind: 'model'; sha: string; file: string; prompt: string; size: number; rotY: number; mindId?: string; mindName?: string }
  /** A made sound (Library → Sounds): placing it sets down an orb with this file and the words it was made from. */
  | { kind: 'sound'; sha: string; file: string; prompt: string; media: SoundMedia; loop: boolean }
  /** Terrain editing (M5d, owners): dig a cell out, or fill one with the world's block `block` (1-based, as in the grid). */
  | { kind: 'terrain'; op: 'dig' }
  | { kind: 'terrain'; op: 'fill'; block: number; name: string; color: string }

interface HeldItemState {
  /** Library item equipped in hand for repeat placement. */
  item: HeldItem | null
  /** ID of an existing world object currently grabbed/carried (G / GRAB), if any. */
  carryingId: string | null
  /** Equip a Library item into hand (clears any carried world object trigger). */
  equip: (item: HeldItem) => void
  /** Unequip the item in hand. */
  clear: () => void
  /** Rotate the equipped shape/model in hand by delta radians. */
  rotateItem: (deltaRad: number) => void
  /** Scale the equipped shape/model in hand by factor. */
  scaleItem: (factor: number) => void
  /** Recolor the equipped shape in hand. */
  colorItem: (color: string) => void
  /** Update the carried world object ID. */
  setCarryingId: (id: string | null) => void
}

/**
 * The Snap switch (Alex, 2026-12-31: "we can have shapes, models, and sounds also snap", and
 * then, of Halo 3's Forge, which had no snapping: "one of my favorite level builders of all
 * time"; he chose a switch). On: everything placed from the hand or set down after a carry
 * rests on the grid. Off: everything, blocks too, stays where it is let go. On to begin with,
 * as blocks always were; the choice is kept on this device.
 */
const KEY_SNAP = 'aweborn.snap'
export const useSnapStore = create<{ snap: boolean; toggle: () => void }>((set, get) => ({
  snap: (() => { try { return localStorage.getItem(KEY_SNAP) !== '0' } catch { return true } })(),
  toggle: () => {
    const snap = !get().snap
    try { localStorage.setItem(KEY_SNAP, snap ? '1' : '0') } catch { /* storage blocked */ }
    set({ snap })
  },
}))

export const useHeldItemStore = create<HeldItemState>((set) => ({
  item: null,
  carryingId: null,
  equip: (item) => set({ item }),
  clear: () => set({ item: null }),
  rotateItem: (deltaRad) =>
    set((s) => {
      if (!s.item || s.item.kind === 'block' || s.item.kind === 'terrain' || s.item.kind === 'sound') return s
      return { item: { ...s.item, rotY: s.item.rotY + deltaRad } }
    }),
  scaleItem: (factor) =>
    set((s) => {
      if (!s.item || s.item.kind === 'block' || s.item.kind === 'terrain' || s.item.kind === 'sound') return s
      const next = Math.min(30, Math.max(0.5, +(s.item.size * factor).toFixed(2)))
      return { item: { ...s.item, size: next } }
    }),
  colorItem: (color) =>
    set((s) => {
      if (!s.item || s.item.kind !== 'shape') return s
      return { item: { ...s.item, color } }
    }),
  setCarryingId: (carryingId) => set({ carryingId }),
}))

/** How far down from your feet a dig/fill reaches (cells), so you never edit ground you can't see. */
const TERRAIN_REACH_DOWN = 3

export interface TerrainTarget {
  /** Global cell */
  gi: number
  j: number
  gk: number
  /** The value it becomes (0 = air) */
  v: number
  /** Cell centre in world coordinates (for the preview) */
  x: number
  y: number
  z: number
}

/**
 * The cell a terrain tool would change right now: the column 1.6 m ahead, between
 * a few cells below your feet and head height. Dig takes the highest non-air cell;
 * fill lands on the highest solid one (it may replace water). Null when there's
 * nothing to dig / no room to fill, or no voxel terrain.
 */
export function computeTerrainTarget(
  item: Extract<HeldItem, { kind: 'terrain' }>,
  s: { x: number; y: number; z: number; fx: number; fz: number } = interiorController.state,
): TerrainTarget | null {
  const t = useWorldStore.getState().voxelTerrain
  if (!t) return null
  const [wx, sy, wz] = t.size
  const gi = Math.floor(s.x + s.fx * 1.6 + wx / 2)
  const gk = Math.floor(s.z + s.fz * 1.6 + wz / 2)
  if (gi < 0 || gk < 0 || gi >= wx || gk >= wz) return null
  const cx = Math.floor(gi / CHUNK), cz = Math.floor(gk / CHUNK)
  const c = getChunk(t, cx, cz)
  if (!c) return null
  const g = c.grid
  const at = (j: number) => cellAt(g, gi - cx * CHUNK, j, gk - cz * CHUNK)
  const feet = Math.floor(s.y + 0.01)
  const top = Math.min(sy - 1, feet + 1)
  const low = Math.max(1, feet - TERRAIN_REACH_DOWN)
  const out = (j: number, v: number): TerrainTarget => ({ gi, j, gk, v, x: gi - wx / 2 + 0.5, y: j + 0.5, z: gk - wz / 2 + 0.5 })
  if (item.op === 'dig') {
    for (let j = top; j >= low; j--) if (at(j) !== 0) return out(j, 0)
    return null
  }
  if (item.block < 1 || item.block > g.blocks.length) return null
  let j = top
  while (j >= low - 1 && (at(j) === 0 || g.liquid[at(j) - 1])) j--
  const fill = j + 1
  if (j < low - 1 || fill > top || fill < 1 || at(fill) === item.block) return null
  return out(fill, item.block)
}

/**
 * Where the player is looking inside a world: from their eye, along the camera's line (the camera
 * looks at the eye from behind, so this is the middle of the screen). Written every frame by the
 * interior's camera (Scene.tsx); `on` is false while the camera is somewhere else (watching a match).
 */
export const viewAim = { on: false, ex: 0, ey: 0, ez: 0, dx: 0, dy: 0, dz: -1 }

/**
 * The cell a block goes in when it is placed by looking (shared/aim-block.ts; playtest 2027-01-01):
 * against the face of the ground or of the block the player looks at, within reach. Null when they
 * look at nothing near enough, or the cell is where they stand: then the old rule places the block.
 * "Filled" is the ground that is not water, and every placed block (and a learner's practice blocks).
 */
export function aimedBlockCell(
  s: { x: number; y: number; z: number } = interiorController.state,
  aim: typeof viewAim = viewAim,
): { x: number; y: number; z: number } | null {
  if (!aim.on) return null
  const worldState = useWorldStore.getState()
  const t = worldState.voxelTerrain
  const wx = t?.size[0] ?? 40
  const wz = t?.size[2] ?? 40
  const key = (x: number, y: number, z: number) => `${Math.floor(x + wx / 2)},${Math.floor(y)},${Math.floor(z + wz / 2)}`
  // Blocks near enough to matter, by the cell their centre is in (a block placed with Snap off fills the cell it is mostly in)
  const blocks = new Set<string>()
  const near = (o: { x: number; y: number; z: number }) => Math.abs(o.x - aim.ex) < 8 && Math.abs(o.y - aim.ey) < 8 && Math.abs(o.z - aim.ez) < 8
  for (const o of worldState.objects.values()) if (o.type === 'block' && near(o)) blocks.add(key(o.x, o.y, o.z))
  for (const o of useTutorialStore.getState().practice) if (near(o)) blocks.add(key(o.x, o.y, o.z))
  const ground = (x: number, y: number, z: number): boolean => {
    if (!t) return y < 0 // no shaped ground: the flat floor
    const gi = Math.floor(x + wx / 2), j = Math.floor(y), gk = Math.floor(z + wz / 2)
    if (gi < 0 || gk < 0 || gi >= wx || gk >= wz || j >= t.size[1]) return false
    if (j < 0) return true
    const cx = Math.floor(gi / CHUNK), cz = Math.floor(gk / CHUNK)
    const c = getChunk(t, cx, cz)
    if (!c) return false
    const v = cellAt(c.grid, gi - cx * CHUNK, j, gk - cz * CHUNK)
    return v !== 0 && !c.grid.liquid[v - 1]
  }
  const hit = aimedCell(
    { x: aim.ex, y: aim.ey, z: aim.ez }, { x: aim.dx, y: aim.dy, z: aim.dz }, [wx, wz],
    (x, y, z) => blocks.has(key(x, y, z)) || ground(x, y, z),
  )
  if (!hit || cellHoldsBody(hit, s, PLAYER_RADIUS, PLAYER_HEIGHT)) return null
  return { x: hit.x, y: hit.y, z: hit.z }
}

/**
 * Compute the exact world position where `item` will land if placed right now
 * in front of the player (`s`), matching Library placement rules:
 *  - Blocks, Snap on: against the face of the ground or block the player looks at, within reach
 *    (`aimedBlockCell`, 2027-01-01). Looking at nothing near enough: the terrain grid cell 2 m ahead,
 *    lifted to terrain surface and stacked on top of any blocks already in that column.
 *  - Shapes and models sit in front of the player at feet height.
 *  - Sounds stand on the ground 3 m ahead and a little to the right (the orb floats above its spot).
 *  - Terrain tools: the cell from `computeTerrainTarget` (or straight ahead if none).
 */
export function computePlacementTarget(
  item: HeldItem,
  s: { x: number; y: number; z: number; fx: number; fz: number } = interiorController.state,
): { x: number; y: number; z: number; scale: number; rotY: number } {
  if (item.kind === 'terrain') {
    const c = computeTerrainTarget(item, s)
    return c ? { x: c.x, y: c.y, z: c.z, scale: 1, rotY: 0 } : { x: s.x + s.fx * 1.6, y: s.y + 0.5, z: s.z + s.fz * 1.6, scale: 1, rotY: 0 }
  }
  const snap = useSnapStore.getState().snap
  if (item.kind === 'block' && !snap) {
    // Snap off: the block goes two metres ahead at the height of your feet, on no cell and no stack
    return { x: s.x + s.fx * 2, y: s.y + 0.5, z: s.z + s.fz * 2, scale: 1, rotY: 0 }
  }
  if (item.kind === 'block') {
    // What the player looks at comes first; it is theirs only (the default `s`), not a spot worked out for somewhere else
    const aimed = s === interiorController.state ? aimedBlockCell(s) : null
    if (aimed) return { ...aimed, scale: 1, rotY: 0 }
    const worldState = useWorldStore.getState()
    const t = worldState.voxelTerrain
    const wx = t?.size[0] ?? 40
    const wz = t?.size[2] ?? 40
    const x = snapToCell(s.x + s.fx * 2, wx)
    const z = snapToCell(s.z + s.fz * 2, wz)
    let y = Math.floor(s.y + 0.01) + 0.5
    if (t) {
      const surface = placeOnTerrain(t, [Math.floor(x + wx / 2), 0, Math.floor(z + wz / 2)]).y
      y = Math.max(y, surface + 0.5)
    }
    y = stackedY(y, x, z, worldState.objects.values())
    return { x, y, z, scale: 1, rotY: 0 }
  }
  if (item.kind === 'sound') {
    // A small orb: a little off to the right, or the avatar hides it from the camera (as CreatePanel spotAhead)
    const p = { x: s.x + s.fx * 3 - s.fz * 1.2, y: s.y, z: s.z + s.fz * 3 + s.fx * 1.2 }
    return { ...(snap ? snapSpot(p, 1, 1) : p), scale: 1, rotY: 0 }
  }
  const dist = item.size / 2 + (item.kind === 'shape' ? 1.5 : 2)
  const p = { x: s.x + s.fx * dist, y: s.y + item.size / 2, z: s.z + s.fz * dist }
  return { ...(snap ? snapSpot(p, item.size, item.size) : p), scale: item.size, rotY: snap ? snapTurnStep(item.rotY) : item.rotY }
}

/** Snap on, for anything but a block: its sides on the cell lines (x and z); the height is left as it is. */
export function snapSpot(at: { x: number; y: number; z: number }, sizeX: number, sizeZ: number): { x: number; y: number; z: number } {
  const t = useWorldStore.getState().voxelTerrain
  return { x: snapSpanToGrid(at.x, t?.size[0] ?? 40, sizeX), y: at.y, z: snapSpanToGrid(at.z, t?.size[2] ?? 40, sizeZ) }
}

/**
 * Where a carried block sits and comes to rest: on the grid, like a block placed from the hand
 * (shared/library.ts snapBlockToGrid). `selfId` is the carried block, which doesn't stack on itself.
 */
export function snapCarriedBlock(at: { x: number; y: number; z: number }, selfId: string): { x: number; y: number; z: number } {
  const worldState = useWorldStore.getState()
  const t = worldState.voxelTerrain
  const wx = t?.size[0] ?? 40
  const wz = t?.size[2] ?? 40
  const surface = t ? placeOnTerrain(t, [Math.floor(snapToCell(at.x, wx) + wx / 2), 0, Math.floor(snapToCell(at.z, wz) + wz / 2)]).y : null
  const others: { type: string; x: number; y: number; z: number }[] = []
  for (const o of worldState.objects.values()) if (o.id !== selfId && o.type === 'block') others.push(o)
  return snapBlockToGrid(at, [wx, wz], surface, others)
}

/**
 * Build the equipped item into the match being played (Phase 10, shared/arena.ts): ask the
 * server, which checks it, records it and tells everyone in the match. Blocks and shapes
 * only, inside the arena. The piece appears when the server's `built` arrives.
 */
function buildInMatch(item: HeldItem, game: Game | null, worldId: string | null): void {
  const say = (text: string) => useChatStore.getState().showNotice(text)
  if (!canBuildInMatch(game)) return say(MATCH_BUILD_NOTICE)
  if (item.kind !== 'block' && item.kind !== 'shape') return say(MATCH_BUILD_KIND_NOTICE)
  const pos = computePlacementTarget(item, interiorController.state)
  const stage = stageOf(game)
  if (!worldId || !stage || !inBounds(stage, pos.x, pos.y, pos.z)) return say(MATCH_BUILD_OUTSIDE_NOTICE)
  const at = { x: pos.x, y: pos.y, z: pos.z }
  sendMatch(worldId, {
    t: 'build', op: 'add',
    obj: item.kind === 'block'
      ? { type: 'block', ...at, material: item.block.id, color: item.block.color }
      : { type: item.shape.id, ...at, rotY: item.rotY, scaleX: item.size, scaleY: item.size, scaleZ: item.size, material: 'default', color: item.color },
  })
}

/** Said when a learner's block misses their plot. */
export const PRACTICE_PLOT_NOTICE = 'Walk to your plot (the lit one) and place it there.'
/** Said when a learner holds something that is not a block or a shape. */
export const PRACTICE_KIND_NOTICE = 'Pick a block or a shape for your plot.'

/**
 * The tutorial's block (Phase 11, slice 3): set down on the learner's own plot in Firstlight.
 * Nothing is written to Origin's record and nothing is sent: the block is this page's alone.
 */
function placePractice(item: HeldItem): string | null {
  const say = (text: string) => { useChatStore.getState().showNotice(text); return null }
  if (item.kind !== 'block' && item.kind !== 'shape') return say(PRACTICE_KIND_NOTICE)
  const { plot, addPractice } = useTutorialStore.getState()
  const pos = computePlacementTarget(item, interiorController.state)
  // A block lands two metres ahead: it counts when it lands on the plot, or when the learner stands on it
  const me = interiorController.state
  if (!plot || !(onPlot(plot, pos.x, pos.z) || onPlot(plot, me.x, me.z))) return say(PRACTICE_PLOT_NOTICE)
  const id = addPractice({ x: pos.x, y: pos.y, z: pos.z, color: item.kind === 'block' ? item.block.color : item.color })
  progress.use('place')
  return id
}

/**
 * Place the currently equipped item in front of the player.
 * Keeps the item in hand for repeat placement (Minecraft-style).
 * Returns the new object ID, or null if nothing was placed.
 */
export function placeEquippedItem(playerId: string): string | null {
  const item = useHeldItemStore.getState().item
  const doc = useUniverseStore.getState().activeWorldDoc
  if (!item || !doc) return null
  // A match changes only its own copy of the arena: nothing is built in the live world from inside one (the server refuses it too).
  // Where the game lets its players build (build together), the piece goes into the match's copy instead.
  const match = useMatchStore.getState()
  if (match.playing) {
    buildInMatch(item, matchGame(), match.worldId ?? useUniverseStore.getState().activeWorldId)
    return null
  }
  // A closed world (Origin) changes only for its builders: say so instead of letting the server snap it back
  if (closedToMe()) {
    // Firstlight (Phase 11): a learner's block goes on their own plot, for them alone, and is thrown away (Q4)
    if (useTutorialStore.getState().step === 'place' && useUniverseStore.getState().activeWorldId === ORIGIN_WORLD_ID) return placePractice(item)
    useChatStore.getState().showNotice(CLOSED_WORLD_NOTICE)
    return null
  }
  if (item.kind === 'terrain') {
    const t = useWorldStore.getState().voxelTerrain
    const c = computeTerrainTarget(item, interiorController.state)
    if (!t || !c) return null
    // The ground under a running match is locked (shared/arena.ts): say so instead of letting the server snap it back
    if (matchLocksCell(t.size, c.gi, c.j, c.gk)) {
      useChatStore.getState().showNotice(TERRAIN_LOCK_NOTICE)
      return null
    }
    return editTerrainCell(doc, t, c.gi, c.j, c.gk, c.v) ? editKey(c.gi, c.j, c.gk) : null
  }
  const pos = computePlacementTarget(item, interiorController.state)
  // The stage (the arena's spot, Phase 10) is the creators': say so instead of letting the server snap it back
  const stage = stageOf(useWorldStore.getState().meta?.game)
  if (stage && inBounds(stage, pos.x, pos.y, pos.z) && !ownsCurrentWorld()) {
    useChatStore.getState().showNotice('Only this world’s builders can place on the stage.')
    return null
  }
  if (item.kind === 'block') {
    return placeBlock(doc, item.block, { x: pos.x, y: pos.y, z: pos.z }, playerId)
  }
  if (item.kind === 'shape') {
    return placeShape(
      doc,
      item.shape,
      { color: item.color, size: item.size },
      { x: pos.x, y: pos.y, z: pos.z },
      playerId,
      item.rotY,
    )
  }
  if (item.kind === 'sound') {
    return placeMedia(doc, { type: 'sound', asset: item.file, prompt: item.prompt, media: item.media, loop: item.loop }, { x: pos.x, y: pos.y, z: pos.z }, playerId)
  }
  const id = placeModel(doc, item.file, item.prompt, { x: pos.x, y: pos.y, z: pos.z }, playerId, {
    scale: item.size,
    rotY: item.rotY,
  })
  // A body from the Minds shelf: once the server has it, it gets the saved mind (its own branch)
  const worldId = useUniverseStore.getState().activeWorldId
  if (item.mindId && worldId) {
    const name = item.mindName ?? 'It'
    void adoptWhenPlaced(worldId, id, item.mindId).then((r) => {
      useChatStore.getState().showNotice(r.ok ? `${name} is here, with everything it remembers.` : r.message || `${name}'s mind didn't come along. Try ✦ on it.`)
    })
  }
  return id
}

export const CARRY_TOGGLE_EVENT = 'aweborn:carry-toggle'
export const PLACE_HELD_EVENT = 'aweborn:place-held'
export const HELD_ADJUST_EVENT = 'aweborn:held-adjust'
export const HELD_RECOLOR_EVENT = 'aweborn:held-recolor'

export type HeldAdjustKind = 'rotLeft' | 'rotRight' | 'grow' | 'shrink' | 'duplicate' | 'delete'

export function triggerCarryToggle(): void {
  window.dispatchEvent(new CustomEvent(CARRY_TOGGLE_EVENT))
}

export function triggerPlaceHeld(): void {
  window.dispatchEvent(new CustomEvent(PLACE_HELD_EVENT))
}

export function triggerHeldAdjust(kind: HeldAdjustKind): void {
  window.dispatchEvent(new CustomEvent<HeldAdjustKind>(HELD_ADJUST_EVENT, { detail: kind }))
}

export function triggerHeldRecolor(color: string): void {
  window.dispatchEvent(new CustomEvent<string>(HELD_RECOLOR_EVENT, { detail: color }))
}
