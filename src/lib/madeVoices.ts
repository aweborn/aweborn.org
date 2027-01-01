/**
 * Are created voices on? (server: CREATED_VOICES, told in /api/player/me as `madeVoices`.)
 * Asked once per page load; off until the server says otherwise, so a failed read changes nothing.
 */
import { AUTH_URL } from './player'

let asked: Promise<boolean> | null = null

export function madeVoicesOn(): Promise<boolean> {
  asked ??= fetch(`${AUTH_URL}/api/player/me`, { credentials: 'include' })
    .then((res) => (res.ok ? res.json() : null))
    .then((me: { madeVoices?: unknown } | null) => me?.madeVoices === true)
    .catch(() => false)
  return asked
}
