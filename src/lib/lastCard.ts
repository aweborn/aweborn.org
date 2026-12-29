/**
 * The last card tapped (Phase 11, Q1b): the world of the last card or link this browser
 * opened, kept so the card portal inside Origin can lead to it. Device only: it is written
 * to local storage here and sent nowhere (public/privacy.html → "On your device").
 *
 * Origin's own card is never kept (the portal stands inside Origin), and neither is an
 * 18+ world: nothing about one stays on the device (lib/offlineCache.ts → uncachedWorlds).
 */
import { create } from 'zustand'
import { ORIGIN_WORLD_ID, isWorldId } from '@aweborn/shared/crdt-schema'
import { parseLastCard, type LastCard } from '@aweborn/shared/origin-interior'

const KEY = 'aweborn.last-card'

function read(): LastCard | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? parseLastCard(JSON.parse(raw), isWorldId, ORIGIN_WORLD_ID) : null
  } catch {
    return null
  }
}

export const useLastCard = create<{ card: LastCard | null }>(() => ({ card: read() }))

/** A card or link was opened: remember its world. */
export function rememberCard(world: { id: string; name: string; color: string; tier?: string; isOrigin?: boolean }): void {
  if (world.isOrigin || world.id === ORIGIN_WORLD_ID || world.tier === 'adult') return
  const card = parseLastCard({ id: world.id, name: world.name, color: world.color, at: Date.now() }, isWorldId, ORIGIN_WORLD_ID)
  if (!card) return
  useLastCard.setState({ card })
  try {
    localStorage.setItem(KEY, JSON.stringify(card))
  } catch {
    /* storage off: the portal knows it until the page closes */
  }
}

/** The world has faded (its lookup said so): the portal stops pointing at it. */
export function forgetCard(worldId: string): void {
  if (useLastCard.getState().card?.id !== worldId) return
  useLastCard.setState({ card: null })
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing to remove */
  }
}
