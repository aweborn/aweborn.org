import { canEditObject, canMoveObject, isWorldOwnerId, type WorldActor } from '@aweborn/shared/world-policy'
import { stageOf } from '@aweborn/shared/game'
import type { PlacedObject } from '@aweborn/shared/crdt-schema'
import { useSyncExternalStore } from 'react'
import { getPlayerSnapshot, subscribePlayer } from './player'
import { useUniverseStore } from '../stores/universeStore'
import { useWorldStore } from '../stores/worldStore'

/**
 * The local player as a world actor (Rough Draft M1): the same rules the
 * server enforces (`shared/world-policy.ts`), so the UI only offers edits
 * that will stick instead of letting them snap back.
 */
export function currentWorldActor(): WorldActor {
  const player = getPlayerSnapshot()
  const id = player && !player.isGuest ? player.playerId : null
  const worldId = useUniverseStore.getState().activeWorldId
  const entry = worldId ? useUniverseStore.getState().worlds.get(worldId) : undefined
  const meta = useWorldStore.getState().meta
  const roles = {
    creator: entry?.creator ?? meta?.creator ?? '',
    coCreators: entry?.coCreators ?? meta?.coCreators ?? [],
  }
  const mine = player?.characters ?? (id ? [id] : [])
  const owner = Boolean(id) && mine.some((c) => isWorldOwnerId(c, roles))
  // Rights belong to the account: what any of your characters placed, you may edit
  return { id, owner, mine: id ? mine : undefined }
}

/** May the local player move / edit / delete this object? */
export function canEditHere(obj: PlacedObject | undefined | null): boolean {
  // On the stage (the arena's spot, Phase 10) only the creator and builders edit
  return canEditObject(currentWorldActor(), obj ?? null, stageOf(useWorldStore.getState().meta?.game))
}

/** May the local player pick this up and move / turn / resize it? Wider than editing while moving is open. */
export function canMoveHere(obj: PlacedObject | undefined | null): boolean {
  return canMoveObject(currentWorldActor(), obj ?? null, stageOf(useWorldStore.getState().meta?.game))
}

/** May the local player change this world's terrain, sky and physics? */
export function ownsCurrentWorld(): boolean {
  return currentWorldActor().owner
}

/** Reactive: does the local player own (create / co-create) the world they're in? */
export function useOwnsCurrentWorld(): boolean {
  useSyncExternalStore(subscribePlayer, getPlayerSnapshot, getPlayerSnapshot)
  useUniverseStore((s) => (s.activeWorldId ? s.worlds.get(s.activeWorldId) : undefined))
  useWorldStore((s) => s.meta)
  return ownsCurrentWorld()
}
