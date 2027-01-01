/**
 * Aweborn — Teleport System (Phase 08, Milestone 8A)
 *
 * Handles teleport links: `https://aweborn.org/w/<worldId>`.
 * NFC cards and QR codes encode these URLs, so this is a permanent public API.
 *
 * Flow: parse the URL on boot → `GET /worlds/:id` on the sync-service →
 * play the arrival flash → **enter the world** (every link lands inside,
 * like opening a game pack; Alex, 2026-10-13) → show a notice. Older links may
 * carry `?a=in`; the query string is ignored.
 *
 * Origin's card (Phase 11): a returning player lands inside it, at the Mana Well (Q10).
 * Someone who has not finished the required set lands in Firstlight, the village inside
 * Origin, and so does a start with no card at all. **Every other card opens its own
 * world, for a first-timer too** (Alex, 2026-12-31, taking back Q1: "a first-timer's card
 * should land them in that world and they'll be leashed to that world"); the leash then
 * holds them around that world (`leash.ts`).
 *
 * `goToOrigin()` is the way back to Origin that is always there (Alex, 2026-12-31: "you can
 * always teleport back to the Origin"): the World Index, ••• More, Your journey and the
 * tutorial's card call it.
 *
 * Tapping a card while the app is open is a normal navigation (new page
 * load), so boot handling covers it. `teleportToId()` is the in-app entry
 * point for share links.
 */

import * as THREE from 'three'
import { create } from 'zustand'
import {
  ORIGIN_WORLD_ID,
  parseTeleportLink,
  type Vec3,
} from '@aweborn/shared/crdt-schema'
import { flightController } from './FlightController'
import { targetLock } from './TargetLock'
import { useUniverseStore } from '../stores/universeStore'
import { recordArrival, useWorldIndexStore } from '../stores/worldIndexStore'
import { grantLeashTo } from './leash'
import { forgetCard, rememberCard } from '../lib/lastCard'
import { hasPlayedBefore } from '../lib/sessionTelemetry'
import { landInFirstlight, setLandedHook, setReturnHook, stayPut } from './firstlight'
import { wentSomewhere, type SavedPlace } from '@aweborn/shared/startPlace'

// ── Config ───────────────────────────────────────────────────────────

const SYNC_URL: string = import.meta.env.VITE_SYNC_URL ?? 'ws://localhost:1234'
/** HTTP origin of the sync-service (ws→http, wss→https). */
export const SYNC_HTTP_URL = SYNC_URL.replace(/^ws/, 'http').replace(/\/+$/, '')

/**
 * Arrival distance from a world's center, where the player briefly appears
 * (inside GravitySystem's captured-orbit band, 0.8–3) before entering it.
 */
const ORBIT_ARRIVAL_DISTANCE = 2.5

/**
 * Origin's card for a first visit: it arrives in space facing the portal (a returning
 * player lands inside Origin; other cards land inside their world). The portal is big
 * (halo r≈2.5, ring r=3). Arrive far enough back that all of it and some sky fit a
 * portrait phone: at 6 it covered most of a 375 px wide screen and people couldn't
 * tell what they were looking at (playtest 2026-12-21). With the camera's start
 * distance of 10 behind the star and a 60° field of view, 14 puts the ring at about
 * half the screen's width.
 */
const PORTAL_ARRIVAL_DISTANCE = 14

/** Pause between the arrival flash and entering the world. */
const ENTER_DELAY_MS = 700

const LOOKUP_TIMEOUT_MS = 8000

/** Offline card tap (M7c): a world we couldn't look up offline, opened once the phone is back online. */
const WAITING_TAP_KEY = 'aweborn.waiting-tap'
/** A saved tap older than this isn't replayed on a later boot (the moment has passed). */
const WAITING_TAP_MAX_MS = 6 * 60 * 60 * 1000

function saveWaitingTap(worldId: string): void {
  try {
    localStorage.setItem(WAITING_TAP_KEY, JSON.stringify({ id: worldId, at: Date.now() }))
  } catch {
    /* storage off: it just won't survive a reload */
  }
}

function takeWaitingTap(): string | null {
  try {
    const raw = localStorage.getItem(WAITING_TAP_KEY)
    if (!raw) return null
    localStorage.removeItem(WAITING_TAP_KEY)
    const v = JSON.parse(raw) as { id?: unknown; at?: unknown }
    if (typeof v.id !== 'string' || typeof v.at !== 'number' || Date.now() - v.at > WAITING_TAP_MAX_MS) return null
    return v.id
  } catch {
    return null
  }
}

// ── Types ────────────────────────────────────────────────────────────

/** Response of `GET /worlds/:id` (server/sync-service/src/index.ts). */
export interface WorldLookup {
  id: string
  name: string
  color: string
  /** Added for the World Index; absent on older servers. */
  creator?: string
  solidified: boolean
  sector: string
  position: Vec3
  isOrigin: boolean
  /** Enclosing world ID if this world is nested inside another world. */
  parentWorldId?: string
  /** What it looks like inside, for its card painting (shared/world-look.ts). */
  look?: string
  /** Its card painting from the image model, if it has one. */
  cardArt?: string
  /** "adult" = an 18+ world (its `name` here is the stand-in, never the real one). */
  tier?: string
}

export interface TeleportNotice {
  kind: 'arrived' | 'error'
  title: string
  detail: string
  color?: string
  /** Something the player can do about it, as a link under the text (a notice with one stays up longer and is laid out as a card). */
  link?: { href: string; label: string }
}

interface TeleportState {
  /** In-flight lookup (for a "Teleporting…" hint). */
  pending: boolean
  notice: TeleportNotice | null
  /** Bumps on every new notice so the toast restarts its timer. */
  noticeSeq: number
  dismiss: () => void
}

export const useTeleportStore = create<TeleportState>((set) => ({
  pending: false,
  notice: null,
  noticeSeq: 0,
  dismiss: () => set({ notice: null }),
}))

export function showNotice(notice: TeleportNotice): void {
  useTeleportStore.setState((s) => ({ notice, noticeSeq: s.noticeSeq + 1 }))
}

// ── Lookup ───────────────────────────────────────────────────────────

type LookupResult =
  | { ok: true; world: WorldLookup }
  | { ok: false; reason: 'not_found' | 'unreachable' }

function offlineFallbackWorld(worldId: string): WorldLookup | null {
  if (worldId === ORIGIN_WORLD_ID) {
    return {
      id: ORIGIN_WORLD_ID,
      name: 'Origin',
      color: '#ffd700',
      creator: 'system',
      solidified: true,
      sector: '0:0:0',
      position: { x: 0, y: 0, z: 0 },
      isOrigin: true,
    }
  }
  const uWorld = useUniverseStore.getState().worlds.get(worldId)
  if (uWorld) {
    return {
      id: uWorld.id,
      name: uWorld.name,
      color: uWorld.color,
      creator: uWorld.creator,
      solidified: uWorld.solidified,
      sector: uWorld.sector,
      position: uWorld.resolvedPosition,
      isOrigin: false,
      ...(uWorld.parentWorldId ? { parentWorldId: uWorld.parentWorldId } : {}),
    }
  }
  const idxEntry = useWorldIndexStore.getState().entries.get(worldId)
  const idxWorld = idxEntry?.world
  if (idxWorld) {
    return {
      id: worldId,
      name: idxWorld.name,
      color: idxWorld.color,
      creator: idxWorld.creator,
      solidified: idxWorld.solidified ?? false,
      sector: idxWorld.sector,
      position: idxWorld.position,
      isOrigin: worldId === ORIGIN_WORLD_ID,
      ...(idxWorld.parentWorldId ? { parentWorldId: idxWorld.parentWorldId } : {}),
    }
  }
  return null
}

async function lookupWorld(worldId: string): Promise<LookupResult> {
  try {
    const res = await fetch(`${SYNC_HTTP_URL}/worlds/${encodeURIComponent(worldId)}`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    })
    if (res.status === 404 || res.status === 400) return { ok: false, reason: 'not_found' }
    if (!res.ok) {
      const fallback = offlineFallbackWorld(worldId)
      return fallback ? { ok: true, world: fallback } : { ok: false, reason: 'unreachable' }
    }
    return { ok: true, world: (await res.json()) as WorldLookup }
  } catch {
    const fallback = offlineFallbackWorld(worldId)
    return fallback ? { ok: true, world: fallback } : { ok: false, reason: 'unreachable' }
  }
}

/**
 * Scatter arrivals around a ring facing the world/portal so an event crowd of
 * 60 card tappers forms a halo looking inward instead of stacking at (0, 0, 6).
 */
function computeArrivalPose(world: WorldLookup): { pos: THREE.Vector3; quat: THREE.Quaternion } {
  const baseDist = world.isOrigin ? PORTAL_ARRIVAL_DISTANCE : ORBIT_ARRIVAL_DISTANCE
  const angleSpread = world.isOrigin ? Math.PI * 1.6 : Math.PI * 0.9
  const theta = (Math.random() - 0.5) * angleSpread
  const radius = baseDist + (world.isOrigin ? Math.random() * 2.2 : (Math.random() - 0.5) * 0.3)
  const yOffset = (Math.random() - 0.5) * (world.isOrigin ? 1.8 : 0.4)

  const target = new THREE.Vector3(world.position.x, world.position.y, world.position.z)
  const pos = new THREE.Vector3(
    target.x + Math.sin(theta) * radius,
    target.y + yOffset,
    target.z + Math.cos(theta) * radius,
  )
  const lookMat = new THREE.Matrix4().lookAt(pos, target, new THREE.Vector3(0, 1, 0))
  const quat = new THREE.Quaternion().setFromRotationMatrix(lookMat)
  return { pos, quat }
}

// ── Teleport System ──────────────────────────────────────────────────

class TeleportSystem {
  private _snapRequested = false
  private _enterTimer: ReturnType<typeof setTimeout> | null = null
  /** How many teleports have landed this page load. A saved spot is never restored on top of one. */
  arrivals = 0
  /** The place this player left off at, if one is saved. Set by locationStore, which reads it (and imports this file). */
  savedPlace: () => Promise<SavedPlace | null> = async () => null
  /** Put the player back at that place now. Set by locationStore too (its `restore()`). */
  restoreSavedPlace: () => Promise<void> = async () => {}

  /**
   * Handle a teleport link in the current URL, if any. Call once on boot.
   * Resets the address bar to `/` afterwards so a reload doesn't re-teleport.
   */
  async handleBootLink(location: Pick<Location, 'pathname'> = window.location): Promise<void> {
    const link = parseTeleportLink(location.pathname)
    if (!link) {
      // No link this time: a card tapped while offline earlier may still be waiting
      const waiting = takeWaitingTap()
      if (waiting) {
        if (navigator.onLine) await this.teleportToId(waiting, true)
        else this.waitForOnline(waiting)
        return
      }
      // No card at all. A player with a place to return to starts where they left off, also with the required
      // set not done (Alex, 2026-12-31): locationStore puts them there. Firstlight is for someone with nowhere
      // to return to (Phase 11); a place saved before they had been anywhere does not count (shared/startPlace.ts).
      if (wentSomewhere(await this.savedPlace())) {
        stayPut()
        return
      }
      await landInFirstlight()
      return
    }
    window.history.replaceState(null, '', '/')

    if (!link.worldId) {
      showNotice({
        kind: 'error',
        title: 'That link doesn’t lead anywhere',
        detail: 'It isn’t a valid world address. You’re at the Aweborn Portal.',
      })
      return
    }
    await this.teleportToId(link.worldId, true)
  }

  /**
   * Look up a world by ID and teleport into it. `card`: this is a card or link being
   * opened (not a jump from inside the game), so its world becomes the last card tapped,
   * which the card portal inside Origin leads to (Phase 11, Q1b).
   * `inside`: the player asked for Origin from inside the game ("Go to Origin"), so with no
   * ladder to read they go inside rather than stopping at the portal.
   */
  async teleportToId(worldId: string, card = false, inside = false): Promise<boolean> {
    useTeleportStore.setState({ pending: true })
    const result = await lookupWorld(worldId)
    useTeleportStore.setState({ pending: false })

    if (!result.ok) {
      if (result.reason === 'unreachable' && !navigator.onLine) {
        // Offline and this phone has never seen the world: keep the tap and open it when the network is back
        this.waitForOnline(worldId)
        showNotice({
          kind: 'arrived',
          title: 'Saved for when you’re online',
          detail: 'No connection, and this phone hasn’t seen that world yet. It opens by itself once you’re back online.',
          color: '#e8b94a',
        })
        return false
      }
      if (result.reason === 'not_found') forgetCard(worldId) // the card portal stops pointing at a world that is gone
      showNotice(
        result.reason === 'not_found'
          ? {
              kind: 'error',
              title: 'This world has faded',
              detail: 'It’s no longer in the universe, or never was. You’re at the Aweborn Portal.',
            }
          : {
              kind: 'error',
              title: 'Couldn’t reach the universe',
              detail: 'Check your connection and try the link again.',
            },
      )
      return false
    }

    if (card) {
      rememberCard(result.world)
      if (!result.world.isOrigin) {
        // A card opens its own world, for a first-timer too (Q1 taken back, Alex 2026-12-31). No waiting
        // for the ladder: the tap stays instant, and this page does not move them to Firstlight later
        stayPut()
        this.teleportTo(result.world)
        return true
      }
      // Origin's card: someone who has not finished the required set lands in Firstlight
      const land = await landInFirstlight()
      // Flying is what is left: out at the portal, facing it, as a first visit always was
      if (land === 'space') { this.teleportTo(result.world, 'outside'); return true }
      if (land === 'village') return true
      this.teleportTo(result.world, land === 'done' || inside)
      return true
    }
    this.teleportTo(result.world)
    return true
  }

  /**
   * The way back to Origin that is always there, for everyone (Alex, 2026-12-31). The same as
   * opening Origin's card: Firstlight for someone with first steps left, the well otherwise.
   */
  goToOrigin(): Promise<boolean> {
    return this.teleportToId(ORIGIN_WORLD_ID, true, true)
  }

  /** Landed in Firstlight instead of where a card or a saved place pointed: that settles the arrival. */
  arrivedInFirstlight(): void {
    this.arrivals++ // the saved place stands down (locationStore → restore)
    this._waitingFor = null
    takeWaitingTap()
    if (this._enterTimer) { clearTimeout(this._enterTimer); this._enterTimer = null } // a card that was on its way into its world
    this._snapRequested = true
    showNotice({ kind: 'arrived', title: 'Firstlight', detail: 'Where everyone starts', color: '#e8b94a' })
  }

  private _waitingFor: string | null = null

  /** Remember an offline tap and replay it on the next `online` event (and on a later boot, within 6 h). */
  private waitForOnline(worldId: string): void {
    saveWaitingTap(worldId)
    if (this._waitingFor) {
      this._waitingFor = worldId // a newer tap replaces the older one; the listener is already armed
      return
    }
    this._waitingFor = worldId
    window.addEventListener(
      'online',
      () => {
        // Give the new network a moment (DNS, captive portals) before looking the world up
        setTimeout(() => {
          const id = this._waitingFor
          this._waitingFor = null
          if (id && takeWaitingTap() === id) void this.teleportToId(id, true)
        }, 1500)
      },
      { once: true },
    )
  }

  /**
   * Teleport into an already-resolved world (Origin: inside for a returning player, to the portal on a first visit).
   * `requiredDone`: the ladder says the required set is behind them, so Origin's card lands inside;
   * `'outside'`: stay out at the portal whatever this browser remembers (the tutorial's flying step).
   */
  teleportTo(world: WorldLookup, requiredDone: boolean | 'outside' = false): void {
    this.arrivals++
    // Arriving anywhere settles an older offline tap (replayed or replaced)
    this._waitingFor = null
    takeWaitingTap()
    const store = useUniverseStore.getState()
    if (this._enterTimer) clearTimeout(this._enterTimer)
    if (store.activeWorldId) store.exitWorld(true)
    targetLock.cancel()
    targetLock.skipFirstSpawnLock() // auto-lock the world we arrive at, not the portal

    // Arrive on a scattered halo facing the world/portal so crowds don't stack on one spot.
    const { pos: arrivalPos, quat: arrivalQuat } = computeArrivalPose(world)
    flightController.reset(arrivalPos, arrivalQuat)
    // Card / link arrivals are never yanked back (M3c): the leash holds them around the world they arrived at
    grantLeashTo(world.isOrigin ? arrivalPos : world.position)
    this._snapRequested = true
    targetLock.requestArrivalEffect()
    recordArrival(world) // sighted by link (a card tap is a link)

    // Origin: a returning player lands inside, at the well; a first visit stays out at the portal
    const enter = !world.isOrigin || (requiredDone !== 'outside' && (requiredDone || hasPlayedBefore()))
    showNotice({
      kind: 'arrived',
      title: world.name,
      detail: enter ? 'Teleporting inside…' : 'The Aweborn Portal',
      color: world.color,
    })

    if (enter) {
      this._enterTimer = setTimeout(() => {
        this._enterTimer = null
        useUniverseStore.getState().enterWorld(world.id)
      }, ENTER_DELAY_MS)
    }
  }

  /**
   * True once after a teleport: FlightSystem snaps the camera to the new
   * position instead of smoothly chasing it across the universe.
   */
  /** Ask FlightSystem to snap the camera on the next frame (e.g. after restoring a saved spot). */
  requestSnap(): void {
    this._snapRequested = true
  }

  consumeSnapRequest(): boolean {
    const requested = this._snapRequested
    this._snapRequested = false
    return requested
  }
}

/** Singleton teleport system. */
export const teleportSystem = new TeleportSystem()
setLandedHook(() => teleportSystem.arrivedInFirstlight())
// The start could not tell who this was (sign-in ran past its 5 s on a slow phone or a crowded network), and now
// it can: with no card and a place to return to, they go back there instead of being landed in Firstlight
setReturnHook(async () => {
  if (teleportSystem.arrivals > 0 || useUniverseStore.getState().activeWorldId) return false
  if (!wentSomewhere(await teleportSystem.savedPlace())) return false
  await teleportSystem.restoreSavedPlace()
  return true
})
