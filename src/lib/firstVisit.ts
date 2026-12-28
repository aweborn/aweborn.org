/**
 * Whether this browser had never opened Aweborn before this page load: its storage for this
 * site was empty when the page started. Read once, before anything else writes there, so
 * main.tsx imports this file first. Storage that can't be read counts as not new.
 *
 * Used to tell a first visit from a return without waiting for sign-in (lib/privacyNotice.ts).
 */
export const freshBrowser: boolean = (() => {
  try {
    return localStorage.length === 0
  } catch {
    return false
  }
})()
