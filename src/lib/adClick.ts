/**
 * Aweborn: arriving from one of our ads on Google (Alex, 2026-12-27: conversions counted by
 * "the click code only; no Google code on aweborn.org").
 *
 * Google adds a code to an ad's link that stands for that tap (`gclid`). This reads it from
 * the address, takes it out of the address bar, and hands it to our own server once the
 * visitor has a player (server/sync-service/src/ad-clicks.ts). No cookie, no storage on the
 * device, no script of Google's. The Privacy page, "Ads that lead to Aweborn", describes it.
 *
 * The code is not sent when the browser asks not to be tracked (Global Privacy Control; the
 * server checks the same signal), when the device is set to a European time zone (there, a
 * code in a link needs consent first, and we ask for none; the Counsel Agent's reading,
 * 2026-12-27), when the game could not give the visitor a player, or when the player is
 * already saved: nothing would ever be reported for it.
 *
 * Before such a visitor saves, the Save panel tells them what saving reports (`adClickPending`).
 *
 * Wrapped so that it can never break play.
 */
import { AUTH_URL, playerReady } from './player'

const PARAM = 'gclid'
/** Letters, digits, `_` and `-`. Case matters to Google, so it is passed on untouched. */
const CODE = /^[A-Za-z0-9_-]{10,200}$/

/**
 * Time zones of the EEA, the UK and Switzerland that are not named `Europe/…`. `Europe/` itself
 * also covers places outside them (Istanbul, Moscow): dropping too many codes is the safe side.
 */
const EUROPEAN_ELSEWHERE = new Set([
  'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Faroe', 'Atlantic/Faeroe',
  'Arctic/Longyearbyen', 'Atlantic/Jan_Mayen', 'Asia/Nicosia', 'Asia/Famagusta', 'Africa/Ceuta',
  'GB', 'GB-Eire', 'Eire', 'Iceland', 'Poland', 'Portugal', 'CET', 'EET', 'MET', 'WET',
])

/** The device's time zone is a European one. Read on the device and sent nowhere. */
export function europeanTimeZone(zone: string | undefined = Intl.DateTimeFormat().resolvedOptions().timeZone): boolean {
  return typeof zone === 'string' && (zone.startsWith('Europe/') || EUROPEAN_ELSEWHERE.has(zone))
}

/** Read the code and take it out of the address bar, leaving the rest of the address as it was. */
function takeCode(): string | null {
  try {
    const url = new URL(window.location.href)
    const code = url.searchParams.get(PARAM)
    if (code === null) return null
    url.searchParams.delete(PARAM)
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    return CODE.test(code) ? code : null
  } catch {
    return null
  }
}

const code = typeof window === 'undefined' ? null : takeCode()

/** This page load began at one of our ads. The session record keeps this, never the code. */
export const arrivedByAd = code !== null

/**
 * Does our server hold a code for this player that saving would report? The Save panel asks, so
 * it can say so before the player decides. The server answers, not this page load: a code kept
 * on an earlier visit still counts, and one that was dropped (Global Privacy Control, a European
 * time zone) does not.
 */
export async function adClickPending(): Promise<boolean> {
  try {
    const res = await fetch(`${AUTH_URL}/api/ads/click`, { credentials: 'include' })
    if (!res.ok) return false
    return ((await res.json()) as { pending?: unknown }).pending === true
  } catch {
    return false
  }
}

/** Hand the code to our server, once. Call at start; it waits for the player by itself. */
export function reportAdClick(): void {
  if (code === null) return
  try {
    if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return
    if (europeanTimeZone()) return
    void playerReady
      .then((player) => {
        if (player.isGuest || !player.isAnonymous) return
        return fetch(`${AUTH_URL}/api/ads/click`, {
          method: 'POST',
          credentials: 'include',
          keepalive: true,
          // text/plain avoids a CORS preflight, like the session report
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ gclid: code }),
        }).then(() => undefined)
      })
      .catch(() => {})
  } catch {
    /* never break play */
  }
}
