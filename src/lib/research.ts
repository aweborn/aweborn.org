/**
 * Taking part in research, client side (server: sync-service `research-consent.ts`;
 * the words: shared/research-consent.ts).
 *
 * A saved player's own yes, apart from the 18+ switch (Alex, 2026-12-31). Off until
 * they read the text, state that they are 18 or older, and agree. `ask` is true for a
 * player who was a research candidate through the 18+ switch before the change: they
 * are out of research until they say yes, and are asked once (ResearchAsk.tsx).
 */
import { RESEARCH_CONSENT_VERSION } from '../../shared/research-consent'
import { AUTH_URL, getPlayerSnapshot, subscribePlayer } from './player'

export type ResearchResult =
  | { ok: true; joined: boolean }
  | { ok: false; message: string }

export interface ResearchSnapshot {
  loaded: boolean
  joined: boolean
  ask: boolean
}

let snapshot: ResearchSnapshot = { loaded: false, joined: false, ask: false }
const listeners = new Set<() => void>()
const publish = (next: ResearchSnapshot) => {
  snapshot = next
  for (const fn of listeners) fn()
}

export const getResearchSnapshot = (): ResearchSnapshot => snapshot
export function subscribeResearch(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Ask the server how it stands (not taking part if it can't be read). */
export async function loadResearch(): Promise<void> {
  const res = await fetch(`${AUTH_URL}/api/player/me`, { credentials: 'include' }).catch(() => null)
  const me = res?.ok ? ((await res.json().catch(() => null)) as { research?: { joined?: boolean; ask?: boolean } } | null) : null
  publish({ loaded: true, joined: Boolean(me?.research?.joined), ask: Boolean(me?.research?.ask) })
}

async function post(body: object): Promise<ResearchResult> {
  const res = await fetch(`${AUTH_URL}/api/player/research`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null)
  if (!res) return { ok: false, message: 'Couldn’t reach Aweborn. Check your connection and try again.' }
  const data = (await res.json().catch(() => ({}))) as { joined?: boolean; message?: string }
  if (!res.ok) return { ok: false, message: data.message ?? 'Something went wrong. Please try again.' }
  publish({ loaded: true, joined: Boolean(data.joined), ask: false })
  return { ok: true, joined: Boolean(data.joined) }
}

/** Say yes. `adult` is the player's own statement that they are 18 or older. */
export const joinResearch = (adult: boolean) => post({ join: true, adult, version: RESEARCH_CONSENT_VERSION })
/** Say no, or stop taking part. */
export const leaveResearch = () => post({ join: false })

// It follows the player: a different player, or a guest becoming saved, asks again.
let seenPlayer: string | null = null
function followPlayer() {
  const p = getPlayerSnapshot()
  const key = p && !p.isGuest ? `${p.playerId}:${p.isAnonymous ? 'a' : 's'}` : null
  if (key === seenPlayer) return
  seenPlayer = key
  if (!key || p?.isAnonymous) publish({ loaded: Boolean(key), joined: false, ask: false })
  else void loadResearch()
}
subscribePlayer(followPlayer)
followPlayer()
