import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import * as THREE from 'three'
import { playerReady, getPlayerSnapshot, subscribePlayer, AUTH_URL, type Player } from '../lib/player'
import { useUniverseStore } from './universeStore'
import { useWorldStore } from './worldStore'
import { flightController } from '../systems/FlightController'
import { interiorController } from '../systems/InteriorController'
import { teleportSystem } from '../systems/TeleportSystem'
import { grantLeashTo } from '../systems/leash'
import { parseTeleportLink } from '@aweborn/shared/crdt-schema'

/**
 * Did this page load come from a teleport link (a card tap, a QR, a shared link)?
 * Read here, when the module loads: `handleBootLink()` puts the address bar back to `/`
 * straight away, so by the time `restore()` runs the path no longer says. Before
 * 2026-12-10 `restore()` looked at the path itself, saw `/`, and put a returning player
 * back at their saved spot on top of the card's teleport (the notice named the card's
 * world; the player was somewhere else).
 */
const bootedFromLink = typeof window !== 'undefined' && parseTeleportLink(window.location.pathname) !== null

/**
 * Where you left off: on reload, a player returns to the same spot, flying in
 * the universe or standing inside a world.
 *
 * Saved on the server per character, so it follows the character to any device
 * or browser (guests included: a guest is an anonymous character). A copy is
 * also kept in this browser for an instant restore and for when the server is
 * unreachable. Written about every 2 s while it changes, and when the tab is
 * hidden or closed.
 */
interface SavedLocation {
  v: 1
  at: number
  flight: { p: [number, number, number]; q: [number, number, number, number] }
  /** Set when the player was inside a world. */
  world?: { id: string; x: number; y: number; z: number; fx: number; fz: number; pitch: number }
}

const SAVE_MS = 1000
const SERVER_MS = 2000
const SERVER_WAIT_MS = 3000
const WORLD_WAIT_MS = 15_000

let owner: string | null = null
let player: Player | null = null
let restoring = true // never overwrite a saved spot before it has been read
let started = false
let booted = false

const ownerKey = (p: Player) => (p.isGuest ? p.playerId : (p.characters[0] ?? p.playerId))
const key = () => `aweborn-location:${owner}`
const storage = (): Storage | null => {
  try {
    return player?.isGuest ? sessionStorage : localStorage
  } catch {
    return null
  }
}

function readLocal(): SavedLocation | null {
  try {
    const raw = storage()?.getItem(key())
    return raw ? (JSON.parse(raw) as SavedLocation) : null
  } catch {
    return null
  }
}

async function readServer(): Promise<SavedLocation | null> {
  try {
    const res = await fetch(`${AUTH_URL}/api/player/location`, { credentials: 'include', signal: AbortSignal.timeout(SERVER_WAIT_MS) })
    if (!res.ok) return null
    return ((await res.json()) as { location: SavedLocation | null }).location
  } catch {
    return null
  }
}

/** The newest valid spot from the server and this browser. */
async function read(): Promise<SavedLocation | null> {
  const [remote, local] = await Promise.all([readServer(), Promise.resolve(readLocal())])
  const best = [remote, local].filter((x): x is SavedLocation => !!x).sort((a, b) => b.at - a.at)
  for (const v of best) {
    const ok = validate(v)
    if (ok) return ok
  }
  return null
}

function validate(v: SavedLocation | null): SavedLocation | null {
  try {
    if (!v || v.v !== 1) return null
    const finite = (xs: number[]) => xs.every((n) => Number.isFinite(n))
    if (!finite(v.flight.p) || !finite(v.flight.q)) return null
    if (v.world && !finite([v.world.x, v.world.y, v.world.z, v.world.fx, v.world.fz, v.world.pitch])) delete v.world
    return v
  } catch {
    return null
  }
}

function snapshot(): SavedLocation {
  const fp = flightController.position
  const fq = flightController.quaternion
  const loc: SavedLocation = { v: 1, at: Date.now(), flight: { p: [fp.x, fp.y, fp.z], q: [fq.x, fq.y, fq.z, fq.w] } }
  const id = useUniverseStore.getState().activeWorldId
  if (id && useWorldStore.getState().loaded) {
    const s = interiorController.state
    loc.world = { id, x: s.x, y: s.y, z: s.z, fx: s.fx, fz: s.fz, pitch: s.pitch }
  }
  return loc
}

let lastSent = ''
let lastSentAt = 0

function save(final = false): void {
  if (restoring || !owner) return
  const loc = snapshot()
  const body = JSON.stringify(loc)
  try {
    storage()?.setItem(key(), body)
  } catch {
    /* full or private mode: the browser copy just isn't kept */
  }
  // To the server: only when it changed, and not too often (the tab-close write always goes)
  const same = JSON.stringify({ ...loc, at: 0 }) === lastSent
  if (same || (!final && Date.now() - lastSentAt < SERVER_MS)) return
  lastSent = JSON.stringify({ ...loc, at: 0 })
  lastSentAt = Date.now()
  void fetch(`${AUTH_URL}/api/player/location`, {
    method: 'POST',
    credentials: 'include',
    keepalive: true,
    // text/plain avoids a CORS preflight, which a closing tab can't wait for
    headers: { 'Content-Type': 'text/plain' },
    body,
  }).catch(() => {})
}

function adopt(p: Player): void {
  if (ownerKey(p) !== owner) firstRead = null // another player's spot was read, or a guest's
  player = p
  owner = ownerKey(p)
  // Only at boot: switching characters mid-session must not teleport you
  if (booted) return
  booted = true
  void restore()
}

/** The saved spot is read once per page: the start asks whether there is one (below), then `restore()` uses it. */
let firstRead: Promise<SavedLocation | null> | null = null
function readOnce(): Promise<SavedLocation | null> {
  return (firstRead ??= read())
}

/**
 * For the start (TeleportSystem → handleBootLink, a visit with no card): the place this player left off at.
 * Null when there is none, and when a link decides the arrival.
 */
teleportSystem.savedPlace = async () => {
  if (bootedFromLink) return null
  // Whoever the page knows now: a sign-in that ran past its 5 s makes the page a guest first and the player later
  const p = getPlayerSnapshot() ?? (await playerReady)
  // (`adopt()` sets the same two; the spot's key in this browser hangs on them)
  if (ownerKey(p) !== owner) { player = p; owner = ownerKey(p); firstRead = null }
  const loc = await readOnce()
  return loc ? { inWorld: !!loc.world, at: { x: loc.flight.p[0], y: loc.flight.p[1], z: loc.flight.p[2] } } : null
}

/** …and for a start that could only be decided late (firstlight.ts → the late landing): go back there now. */
teleportSystem.restoreSavedPlace = () => restore()

async function restore(): Promise<void> {
  restoring = true
  // A teleport link decides where you arrive (also a card tapped offline earlier, replayed at boot)
  const loc = bootedFromLink ? null : await readOnce()
  if (!loc || teleportSystem.arrivals > 0) {
    restoring = false
    return
  }
  const [px, py, pz] = loc.flight.p
  const [qx, qy, qz, qw] = loc.flight.q
  flightController.reset(new THREE.Vector3(px, py, pz), new THREE.Quaternion(qx, qy, qz, qw))
  grantLeashTo({ x: px, y: py, z: pz })
  useUniverseStore.getState().updatePlayerState({ x: px, y: py, z: pz }, { x: 0, y: 0, z: 0 }, { x: qx, y: qy, z: qz, w: qw }, 0)
  teleportSystem.requestSnap()

  if (loc.world) {
    // Only go back inside once the world is known (it may be gone); the spot is applied on entry
    const id = loc.world.id
    const known = await new Promise<boolean>((resolve) => {
      // Origin is always there (it is kept out of the worlds map; universeStore → refreshWorlds)
      if (id === ORIGIN_WORLD_ID || useUniverseStore.getState().worlds.has(id)) return resolve(true)
      const t = setTimeout(() => done(false), WORLD_WAIT_MS)
      const unsub = useUniverseStore.subscribe((s) => {
        if (s.worlds.has(id)) done(true)
      })
      function done(v: boolean) {
        clearTimeout(t)
        unsub()
        resolve(v)
      }
    })
    if (known && !useUniverseStore.getState().activeWorldId && teleportSystem.arrivals === 0) {
      const w = loc.world
      interiorController.restoreOnNextReset({ x: w.x, y: w.y, z: w.z, fx: w.fx, fz: w.fz, pitch: w.pitch })
      useUniverseStore.getState().enterWorld(id)
    }
  }
  restoring = false
}

export function startLocationPersistence(): void {
  if (started) return
  started = true
  void playerReady.then(adopt)
  subscribePlayer(() => {
    const p = getPlayerSnapshot()
    if (p && ownerKey(p) !== owner) adopt(p)
    else if (p) player = p
  })
  setInterval(() => save(), SAVE_MS)
  window.addEventListener('pagehide', () => save(true))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save(true)
  })
}
