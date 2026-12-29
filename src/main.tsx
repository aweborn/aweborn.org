// First: whether this browser has been here before, read before anything writes to its storage
import './lib/firstVisit'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { initOfflineCache } from './lib/offlineCache'
import { useUniverseStore } from './stores/universeStore'
import { takeJoinLink } from './lib/mesh'
import { takeDeviceLinkUrl } from './lib/deviceLink'
import { markSession, startSessionTelemetry } from './lib/sessionTelemetry'
import { reportAdClick } from './lib/adClick'
import { installPeerAssets } from './lib/peerAssets'
import { recoverFromMissingCode } from './lib/lateCode'

// How this opening of the game goes: load time, frames, time spent (Privacy: "How a session went")
startSessionTelemetry()
// Arrived from one of our ads on Google: hand the click code to our server (Privacy: "Ads that lead to Aweborn")
reportAdClick()

// A deploy can replace this build between the page and its code arriving: reload once for the new one
recoverFromMissingCode()

// Models and sounds may come from a phone on the same network that already has them (Phase 06 →
// Assets from a nearby device). Before anything loads one.
installPeerAssets()

// A phone camera opened a Play nearby code (/j#<offer>, M7b): the panel joins once the app is up
takeJoinLink()
// …or a device link code (/link#<code>, M9): the account panel opens with it filled in
takeDeviceLinkUrl()

/**
 * The built page loads the game's stylesheet without letting it block the boot splash
 * (vite.config.ts, stylesheetAfterSplash). React must not draw before it is applied, or the
 * first frame of the interface would be unstyled. It has nearly always arrived long before
 * the code; this waits when it hasn't, and gives up after 8 seconds so a lost stylesheet
 * can't keep the game from starting.
 */
function appStylesReady(): Promise<void> {
  const link = document.querySelector<HTMLLinkElement>('link[data-app-css]')
  if (!link) return Promise.resolve() // dev: styles come with the code
  const applied = () => link.rel === 'stylesheet' && !!link.sheet
  if (applied()) return Promise.resolve()
  return new Promise((resolve) => {
    const giveUpAt = Date.now() + 8000
    const timer = setInterval(() => {
      if (!applied() && Date.now() < giveUpAt) return
      clearInterval(timer)
      resolve()
    }, 30)
  })
}

// The offline cache lives in IndexedDB (async), so load it before the first render: a cold offline card tap
// must find its cached worlds just as it did when the cache was synchronous localStorage (M7a, 2026-10-28)
void Promise.all([initOfflineCache().catch(() => {}), appStylesReady()])
  .catch(() => {})
  .finally(() => {
    useUniverseStore.getState().hydrateFromOfflineCache()
    createRoot(document.getElementById('root')!).render(
      <App />,
    )
    requestAnimationFrame(() => markSession('app'))
  })

// <input type="checkbox" switch> (Make panel's "Loop" etc.): native in Safari; polyfilled only where missing
if (!('switch' in HTMLInputElement.prototype)) void import('./vendor/input-switch-polyfill.js')

// Register the offline app-shell service worker in production (and when supported)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const warm = () => {
          const urls = Array.from(
            // (the game's stylesheet starts life as a preload: data-app-css finds it either way)
            document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel="stylesheet"][href], link[data-app-css][href]'),
          )
            .map((el) => ('src' in el && el.src ? el.src : 'href' in el ? el.href : ''))
            .filter((u) => u.startsWith(window.location.origin))
          const worker = reg.active ?? reg.installing ?? reg.waiting
          worker?.postMessage({ type: 'WARM_SHELL', urls })
        }
        if (reg.active) warm()
        reg.addEventListener('updatefound', () => {
          reg.installing?.addEventListener('statechange', () => {
            if (reg.active) warm()
          })
        })
      })
      .catch(() => {})
  })
}
