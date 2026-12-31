/**
 * Aweborn — lock-on targeting
 *
 * The player locks onto a world (V, a click or a tap, or the World Index's
 * "Show the way"); the HUD then marks it, says how far it is and points to it
 * when it is out of view. Getting there is flying.
 *
 * This file was the warp system. Warp (hold to charge, let go to leap to the
 * locked world) was removed on 2026-12-31 (Alex: "Let's remove warp. We want
 * it to feel vast!"; phases/11-tutorial-village.md → Decisions). What is left
 * is the lock, and the arrival flash that card and link teleports ask for.
 * The file and its names keep "warp" until the pull request that renames them.
 */

import * as THREE from 'three'
import { autoLockPick } from '@aweborn/shared/targetPointer'
import { inputManager } from './InputManager'
import type { WorldEntry } from '@aweborn/shared/crdt-schema'
import { ORIGIN_POSITION, ORIGIN_WORLD_ENTRY } from '@aweborn/shared/crdt-schema'

// ── Tuning Constants ─────────────────────────────────────────────────

/** Maximum lock-on range (scene units). */
const LOCK_ON_RANGE = 200

/** Portal position (Origin, the center of the universe). */
const PORTAL_POSITION = new THREE.Vector3(ORIGIN_POSITION.x, ORIGIN_POSITION.y, ORIGIN_POSITION.z)

/**
 * The Aweborn Portal's WorldEntry (Origin), so it can participate in the
 * lock-on system like any other world. The store keeps Origin out of
 * `worlds`, so it's added here exactly once.
 */
const PORTAL_ENTRY: WorldEntry = ORIGIN_WORLD_ENTRY

// ── Types ────────────────────────────────────────────────────────────

export type WarpPhase = 'idle' | 'locked'

export interface WarpState {
  phase: WarpPhase
  /** The world currently locked on to (null if no lock). */
  lockedTarget: WorldEntry | null
  /** Scene-space position of the locked target. */
  lockedTargetPosition: THREE.Vector3 | null
  /** All candidate worlds sorted by distance. */
  candidates: { world: WorldEntry; distance: number; scenePos: THREE.Vector3 }[]
  /** Whether auto-lock mode is active. */
  autoLock: boolean
  /** Screen-space position of the locked target (0-1 normalized, null if no lock). */
  targetScreenPos: { x: number; y: number } | null
  /**
   * The locked target is out of view: the screen angle to turn toward (radians, 0 = right,
   * π/2 = down), for the arrow at the screen edge. Null while it is in view or there is no lock.
   */
  targetPointerAngle: number | null
  /** The player has not visited a world yet: the lock skips Origin and its marker is larger. */
  newcomer: boolean
}

// ── Warp System ──────────────────────────────────────────────────────

class WarpSystem {
  private _phase: WarpPhase = 'idle'
  private _lockedTarget: WorldEntry | null = null
  private _lockedTargetPosition: THREE.Vector3 | null = null
  private _candidates: { world: WorldEntry; distance: number; scenePos: THREE.Vector3 }[] = []

  /**
   * Screen-space position of the locked target, set externally by the
   * FlightSystem which has access to the camera for 3D→2D projection.
   * Values are in CSS percentages (0-100).
   */
  private _targetScreenPos: { x: number; y: number } | null = null
  private _targetPointerAngle: number | null = null

  /** No world visited yet (set by Scene from the progress store). See shared/targetPointer.ts. */
  private _newcomer = false
  /**
   * Can a newcomer enter and reach this world? Set by Scene, which knows the 18+ door and
   * the beginner cradle. A newcomer's lock skips Origin only for a world this allows.
   */
  newcomerCanGo: (world: WorldEntry) => boolean = () => true
  /** The current lock was picked by auto-lock, not by the player (tap, J, World Index). */
  private _lockIsAuto = false

  /**
   * Auto-lock mode — when true, the system automatically locks onto
   * the nearest world whenever idle, so there is always somewhere to go.
   * Defaults to true for beginner onboarding.
   */
  private _autoLock = true

  /**
   * Tracks whether the very first auto-lock has fired.
   * On first spawn, we always lock to the Aweborn Portal (donation target).
   */
  private _firstSpawnDone = false

  /** Set by requestArrivalEffect(), cleared by consumeArrivalEffect(). */
  private _arrivalEffectRequested = false

  /** The lock came from the World Index or a guide: no range limit (the world may be anywhere). */
  private _remote = false

  /**
   * J / Esc presses latched once per render frame by `captureInput()` and
   * consumed by the next physics step. Input edges are computed per render
   * frame, but `update()` runs per fixed 60 Hz step: on a 120 Hz display half
   * the frames have no step (edge lost), at low fps a frame has several
   * (edge seen twice).
   */
  private _pendingLockOn = false
  private _pendingEscape = false

  /** Call once per render frame, right after `inputManager.beginFrame()`. */
  captureInput(): void {
    const events = inputManager.getEvents()
    if (events.justPressed.has('lockOn')) this._pendingLockOn = true
    if (events.justPressed.has('escape')) this._pendingEscape = true
  }

  /**
   * Update the lock for one physics step.
   *
   * @param playerPos  Current player position
   * @param worlds  All known worlds from the universe CRDT
   */
  update(
    playerPos: THREE.Vector3,
    worlds: Map<string, WorldEntry>,
  ): void {
    const lockOnPressed = this._pendingLockOn
    const escapePressed = this._pendingEscape
    this._pendingLockOn = false
    this._pendingEscape = false

    // ── Update candidates (distance-sorted worlds) ──
    this._updateCandidates(playerPos, worlds)

    switch (this._phase) {
      case 'idle':
        // J pressed → cycle to next candidate (or lock nearest if not auto-locked)
        if (lockOnPressed && this._candidates.length > 0) {
          this._lockOn(this._candidates[0])
        }

        // Auto-lock: automatically lock onto nearest candidate when idle
        if (this._autoLock && this._candidates.length > 0) {
          // A newcomer gets the nearest world that isn't Origin (they are already next to Origin).
          const pick = autoLockPick(this._candidates, PORTAL_ENTRY.id, this._newcomer, (c) => this.newcomerCanGo(c.world)) ?? this._candidates[0]
          if (!this._firstSpawnDone) {
            // First spawn → lock onto the Aweborn Portal (unless a newcomer has a world to go to)
            const portalCandidate = this._candidates.find((c) => c.world.id === PORTAL_ENTRY.id)
            // Portal not in range yet (unlikely) → fall back to nearest
            this._lockOn(this._newcomer || !portalCandidate ? pick : portalCandidate)
            this._firstSpawnDone = true
          } else {
            this._lockOn(pick)
          }
          this._lockIsAuto = true
        }
        break

      case 'locked':
        // J pressed again → cycle to next candidate
        if (lockOnPressed) {
          this._cycleTarget()
        }
        // The game locked a newcomer onto Origin (their progress loaded after the first
        // lock, or no world was in range yet): move the lock to a world once there is one.
        if (this._newcomer && this._lockIsAuto && this._lockedTarget?.id === PORTAL_ENTRY.id) {
          const pick = autoLockPick(this._candidates, PORTAL_ENTRY.id, true, (c) => this.newcomerCanGo(c.world))
          if (pick && pick.world.id !== PORTAL_ENTRY.id) {
            this._lockOn(pick)
            this._lockIsAuto = true
          }
        }
        // Escape or target out of range → cancel lock (World Index locks have no range)
        if (escapePressed || (!this._remote && !this._isTargetInRange(playerPos))) {
          this._cancelLock()
        }
        break
    }
  }

  /** The current lock (for HUD/visuals). */
  getState(): WarpState {
    return {
      phase: this._phase,
      lockedTarget: this._lockedTarget,
      lockedTargetPosition: this._lockedTargetPosition,
      candidates: this._candidates,
      autoLock: this._autoLock,
      targetScreenPos: this._targetScreenPos,
      targetPointerAngle: this._targetPointerAngle,
      newcomer: this._newcomer,
    }
  }

  /** Drop the lock. */
  cancel(): void {
    this._cancelLock()
  }

  /**
   * Ask WarpEffect to play the arrival flash + particles at the player's
   * position (e.g. after a teleport link). Consumed once per request.
   */
  requestArrivalEffect(): void {
    this._arrivalEffectRequested = true
  }

  /** Used by WarpEffect: true once per requestArrivalEffect(). */
  consumeArrivalEffect(): boolean {
    const requested = this._arrivalEffectRequested
    this._arrivalEffectRequested = false
    return requested
  }

  /**
   * Skip the "first spawn locks onto the portal" onboarding rule, e.g. when a
   * teleport link spawned the player at a world: lock the nearest instead.
   */
  skipFirstSpawnLock(): void {
    this._firstSpawnDone = true
  }

  /**
   * Lock onto a world anywhere in the universe (World Index "Show the way",
   * Firstlight's pointer). The HUD points to it however far it is. V or Esc drops it.
   */
  lockRemote(world: WorldEntry): void {
    this._lockOn({
      world,
      scenePos: new THREE.Vector3(world.resolvedPosition.x, world.resolvedPosition.y, world.resolvedPosition.z),
    })
    this._remote = true
    this._firstSpawnDone = true
  }

  /**
   * Lock onto a world in range by id (touch: tap the planet or its radar blip).
   * False if it isn't a candidate (too far).
   */
  lockOnto(worldId: string): boolean {
    const c = this._candidates.find((x) => x.world.id === worldId)
    if (!c) return false
    this._lockOn(c)
    this._firstSpawnDone = true
    return true
  }

  /** Next target in range, like pressing J (touch: tap the target chip). */
  cycleTarget(): void {
    this._pendingLockOn = true
  }

  /**
   * Set the screen-space position of the locked target.
   * Called by FlightSystem each frame after projecting the 3D position.
   * @param pos  Normalized screen coords (x: 0-100%, y: 0-100%), or null to clear.
   */
  setTargetScreenPos(pos: { x: number; y: number } | null): void {
    this._targetScreenPos = pos
  }

  /** The locked target is out of view: which way to turn (see WarpState.targetPointerAngle). */
  setTargetPointerAngle(angle: number | null): void {
    this._targetPointerAngle = angle
  }

  /** Called by Scene when the progress store changes: true until the player has visited a world. */
  setNewcomer(newcomer: boolean): void {
    this._newcomer = newcomer
  }

  // ── Private ──

  private _updateCandidates(playerPos: THREE.Vector3, worlds: Map<string, WorldEntry>): void {
    this._candidates = []

    // Include the Aweborn Portal as a target
    const portalDist = PORTAL_POSITION.distanceTo(playerPos)
    if (portalDist < LOCK_ON_RANGE) {
      this._candidates.push({ world: PORTAL_ENTRY, distance: portalDist, scenePos: PORTAL_POSITION.clone() })
    }

    for (const world of worlds.values()) {
      if (world.parentWorldId) continue
      const scenePos = new THREE.Vector3(world.resolvedPosition.x, world.resolvedPosition.y, world.resolvedPosition.z)
      const distance = scenePos.distanceTo(playerPos)
      if (distance < LOCK_ON_RANGE) {
        this._candidates.push({ world, distance, scenePos })
      }
    }
    // Sort by distance
    this._candidates.sort((a, b) => a.distance - b.distance)
  }

  private _lockOn(candidate: { world: WorldEntry; scenePos: THREE.Vector3 }): void {
    this._lockedTarget = candidate.world
    this._lockedTargetPosition = candidate.scenePos.clone()
    this._phase = 'locked'
    this._remote = false
    this._lockIsAuto = false
  }

  private _cycleTarget(): void {
    if (this._candidates.length === 0) {
      this._cancelLock()
      return
    }
    // Find current target in candidates and move to next
    const currentIdx = this._candidates.findIndex((c) => c.world.id === this._lockedTarget?.id)
    const nextIdx = (currentIdx + 1) % this._candidates.length
    this._lockOn(this._candidates[nextIdx])
  }

  private _cancelLock(): void {
    this._phase = 'idle'
    this._lockedTarget = null
    this._lockedTargetPosition = null
    this._remote = false
  }

  private _isTargetInRange(playerPos: THREE.Vector3): boolean {
    if (!this._lockedTargetPosition) return false
    return this._lockedTargetPosition.distanceTo(playerPos) < LOCK_ON_RANGE * 1.5
  }
}

/** Singleton lock-on system. */
export const warpSystem = new WarpSystem()
