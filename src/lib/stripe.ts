/**
 * Stripe.js, kept off first load (2026-12-23).
 *
 * It is 319 KB over the wire and 1.3 MB to parse, and until now every opening of the
 * game downloaded it: '@stripe/stripe-js' adds the script tag as soon as it is imported.
 * The '/pure' entry adds it only when loadStripe() is called. It is called once, at
 * whichever of these comes first:
 *   - the player is in sight of Origin, where giving happens (Alex, 2026-12-23: *"I
 *     definitely want it separated from the initial load. Can it load when the player
 *     sights the origin?"*). A player who starts at Origin is in sight of it from the
 *     first frame, so this also waits for the loading screen to go and for a quiet moment;
 *   - the donation sheet reaches its payment step.
 */
import { loadStripe } from '@stripe/stripe-js/pure'
import type { Stripe } from '@stripe/stripe-js' // types only: the plain entry's script tag is never reached

const key: string = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || ''
let stripe: Promise<Stripe | null> | null = null

/** Stripe, loading its script on the first call. Null when no key is configured. */
export function getStripe(): Promise<Stripe | null> | null {
  if (!key) return null
  if (!stripe) {
    const loading = loadStripe(key)
    stripe = loading
    // The script didn't arrive (no signal): the next ask tries again instead of keeping the failure
    loading.catch(() => {
      if (stripe === loading) stripe = null
    })
  }
  return stripe
}

let sceneUp = false
let warmed = false

/** App: the loading screen is gone. Nothing here loads before that. */
export function stripeSceneUp(): void {
  sceneUp = true
}

/**
 * The player is in sight of Origin (worldIndexStore's scan, twice a second while that is so):
 * have Stripe ready for the donation sheet. Once per opening of the game; not offline, and
 * not for a player who asked their browser to save data (the sheet still loads it on demand).
 */
export function warmStripe(): void {
  if (warmed || !sceneUp || !key) return
  if (!navigator.onLine || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
  warmed = true
  const load = () => void getStripe()?.catch(() => {})
  if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 4000 })
  else setTimeout(load, 1500)
}
