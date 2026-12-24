/**
 * The game's code that loads after the scene is up (2026-12-23).
 *
 * On a weak signal a player waits for every kilobyte of code that comes before the scene
 * (docs/research/2026-12-first-load: about a second per 50 KB). So the first chunk holds
 * only what it takes to show space and its HUD, and the rest comes in pieces:
 *
 *   LateUi        the sheets, toasts and banners (asked for as the scene appears)
 *   SceneEffects  bloom and vignette (as the scene appears, on quality tiers that have them)
 *   Interior      everything drawn inside a world, with the model loader
 *   meshoptimizer the model simplifier (stores/modelShapes.ts)
 *   MeshPanel     Play nearby
 *
 * Three things keep that from costing anything later:
 *   - `warmLateCode` fetches the pieces nobody has asked for yet, a few seconds after the scene
 *     is up, so stepping into a world or opening Play nearby never waits on the network, and
 *     a deploy that removes this build's files can't strand a session that has been open a while;
 *   - every piece is then handed to the service worker's cache, so the next visit has all of
 *     it, with or without a connection;
 *   - a piece that can't be fetched is tried again, and the parts of the page that wait on
 *     one sit behind `Quiet`, so a failure costs that part and not the game.
 */

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** `load`, tried again a couple of times if the network lets it down. */
export function retrying<T>(load: () => Promise<T>, tries = 3, waitMs = 1500): () => Promise<T> {
  return async () => {
    for (let left = tries; ; left--) {
      try {
        return await load()
      } catch (err) {
        if (left <= 1) throw err
        await sleep(waitMs)
      }
    }
  }
}

export const loadLateUi = retrying(() => import('../components/LateUi'))
export const loadSceneEffects = retrying(() => import('../components/SceneEffects'))
export const loadInterior = retrying(() => import('../components/Interior'))
export const loadMeshPanel = retrying(() => import('../components/MeshPanel'))
const loadSimplifier = retrying(() => import('meshoptimizer'))

/** Hand every file of this build the page has loaded to the service worker's cache (public/sw.js). */
function keepLoadedFiles(): void {
  const sw = navigator.serviceWorker?.controller
  if (!sw) return
  const mine = `${window.location.origin}/assets/`
  const urls = new Set<string>()
  for (const e of performance.getEntriesByType('resource')) if (e.name.startsWith(mine)) urls.add(e.name.split('?')[0]!)
  if (urls.size) sw.postMessage({ type: 'WARM_SHELL', urls: [...urls] })
}

/**
 * App, once the scene is up: fetch the pieces nobody has asked for yet, one at a time with a
 * pause between, then keep everything. Returns a function that stops it. Skipped for a
 * player who asked their browser to save data (each piece still loads when it is needed).
 */
export function warmLateCode(): () => void {
  let stopped = false
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  void (async () => {
    if (!saveData) {
      await sleep(4000)
      for (const load of [loadInterior, loadSimplifier, loadMeshPanel]) {
        if (stopped) return
        await load().catch(() => {}) // needed later, it is asked for again then
        await sleep(1500)
      }
    }
    for (const after of [3000, 30_000]) {
      await sleep(after)
      if (stopped) return
      keepLoadedFiles()
    }
  })()
  return () => {
    stopped = true
  }
}

const RELOADED = 'aweborn.reloaded-for-code'
/**
 * main.tsx, once. A piece of code that can't be fetched in the first moments of a visit most
 * likely means a deploy replaced this build between the page and its code arriving: load the
 * page again, once, to get the new build. Later in a visit nothing reloads under the player;
 * the piece is retried when it is next needed.
 */
export function recoverFromMissingCode(): void {
  window.addEventListener('vite:preloadError', () => {
    if (performance.now() > 30_000 || !navigator.onLine) return
    try {
      if (sessionStorage.getItem(RELOADED)) return
      sessionStorage.setItem(RELOADED, '1')
    } catch {
      return // no storage to remember that we tried: don't risk reloading in a loop
    }
    window.location.reload()
  })
}
