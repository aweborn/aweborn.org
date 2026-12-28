/**
 * Aweborn: telling players in the game that the Privacy page changed.
 *
 * The Terms and the Privacy page promise it for a significant change. Alex, 2026-12-28
 * (the Counsel Agent's card): one notice covers the two changes so far that players were
 * never told about: findings may be offered for a fee (2026-12-22), and ads on Google that
 * lead to Aweborn (docs/research/2026-12-ad-grants-click-code). components/PrivacyNotice.tsx
 * shows it.
 *
 * Who sees it: a browser that has opened Aweborn before, once. A browser on its very first
 * visit (its storage for this site was empty when the page started, lib/firstVisit.ts) arrived
 * under the page as it is now, so it is marked as up to date and never shown the notice. It
 * does not depend on sign-in, which can be slow or fail: someone who was here before and has
 * since signed out or lost their session is still told. The mark is one entry in this
 * browser's own storage and holds only the notice's date. It is per browser: a saved player
 * on a second device they already used sees the notice there too, and one who signs in on a
 * brand-new browser does not.
 *
 * For the next significant change: put its lines in PRIVACY_NOTICE_LINES and move the date.
 */
import { freshBrowser } from './firstVisit'

/** The date of the change the notice tells about. A browser that has seen this one is not shown it again. */
export const PRIVACY_NOTICE_DATE = '2026-12-28'
const SEEN_KEY = 'aweborn.privacy.notice'

export const PRIVACY_NOTICE_LINES = [
  'Aweborn now advertises on Google, never inside Aweborn. When an ad leads someone to save a player, we tell Google it worked.',
  'We may share what we learn across many players, sometimes for a fee. Your information is never sold.',
] as const

function seen(): boolean | null {
  try {
    return localStorage.getItem(SEEN_KEY) === PRIVACY_NOTICE_DATE
  } catch {
    return null // storage blocked: we could never remember a dismissal, so never show it
  }
}

/** Remember that this browser is up to date. */
export function markPrivacyNoticeSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, PRIVACY_NOTICE_DATE)
  } catch {
    /* storage blocked */
  }
}

/** Whether to show the notice on this page load. Marks a first-time browser as up to date. */
export function privacyNoticeDue(): boolean {
  if (seen() !== false) return false
  if (!freshBrowser) return true
  markPrivacyNoticeSeen()
  return false
}
