/**
 * Aweborn — Warp System
 *
 * Lock-on targeting + warp charge/leap mechanics. The player can
 * lock onto a distant world (V, or click it), then hold Shift to charge a warp
 * and release to leap across the universe.
 *
 * Per ROADMAP:
 *  1. Lock on (V / click) → target indicator on a distant world
 *  2. Hold Shift → charge meter fills (1-3 sec)
 *  3. Release K → SNAP. Warp-leap toward target
 *  4. Arrive near target in gravity well with residual velocity
 *
 * Warp isn't instant teleport — you arrive with momentum.
 */

import * as THREE from 'three'
import { autoLockPick } from '@aweborn/shared/targetPointer'
import { inputManager } from './InputManager'
import { flightController } from './FlightController'
import type { WorldEntry } from '@aweborn/shared/crdt-schema'
import { ORIGIN_POSITION, ORIGIN_WORLD_ENTRY } from '@aweborn/shared/crdt-schema'
import { audio } from '../audio/engine'

// ── Tuning Constants ─────────────────────────────────────────────────

/** Maximum lock-on range (scene units). */
const LOCK_ON_RANGE = 200

/** Minimum charge to trigger warp (0-1). Prevents accidental warps. */
const MIN_CHARGE_THRESHOLD = 0.25

/** Full charge time in seconds. */
const FULL_CHARGE_TIME = 2.5

/** Arrival offset from target (units). 0 = snap to center. */
const ARRIVAL_OFFSET = 0

/** Warp leap animation duration (seconds). */
const WARP_LEAP_DURATION = 0.6

/** Portal position (Origin, the center of the universe). */
const PORTAL_POSITION = new THREE.Vector3(ORIGIN_POSITION.x, ORIGIN_POSITION.y, ORIGIN_POSITION.z)

/**
 * The Aweborn Portal's WorldEntry (Origin), so it can participate in the
 * lock-on / warp system like any other world. The store keeps Origin out of
 * `worlds`, so it's added here exactly once.
 */
const PORTAL_ENTRY: WorldEntry = ORIGIN_WORLD_ENTRY

// ── Types ────────────────────────────────────────────────────────────

export type WarpPhase = 'idle' | 'locked' | 'charging' | 'leaping' | 'arriving'

export interface WarpState {
  phase: WarpPhase
  /** The world currently locked on to (null if no lock). */
  lockedTarget: WorldEntry | null
  /** Scene-space position of the locked target. */
  lockedTargetPosition: THREE.Vector3 | null
  /** Charge progress (0-1). */
  chargeProgress: number
  /** Leap progress (0-1, during the leap animation). */
  leapProgress: number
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
  private _chargeProgress = 0
  private _leapProgress = 0
  private _leapStartPos = new THREE.Vector3()
  private _leapEndPos = new THREE.Vector3()
  private _leapStartQuat = new THREE.Quaternion()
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
   * the nearest world whenever idle, making warp the first interaction.
   * Defaults to true for beginner onboarding.
   */
  private _autoLock = true

  /**
   * Tracks whether the very first auto-lock has fired.
   * On first spawn, we always lock to the Aweborn Portal (donation target).
   */
  private _firstSpawnDone = false

  /**
   * Brief cooldown after arrival before auto-lock re-engages,
   * so the player has a moment to orient.
   */
  private _autoLockCooldown = 0
  private static readonly AUTO_LOCK_COOLDOWN_TIME = 0.3

  /** Set by requestArrivalEffect(), cleared by consumeArrivalEffect(). */
  private _arrivalEffectRequested = false

  /** The lock came from the World Index: no range limit (the world may be anywhere). */
  private _remote = false
  /** A remote leap just finished: the camera should snap, not chase across the universe. */
  private _snapRequested = false

  /**
   * Warp unlocks at chapter 7 (Rough Draft M3c). Lock-on still works (it's how
   * you find your way); only the charge is gated. Open until the progress
   * store says otherwise, so guests and outages are never stranded. Card and
   * link arrivals (TeleportSystem) never pass through here.
   */
  private _allowed = true
  private _deniedAt = 0
  /** Called (throttled) when someone tries to warp before it's unlocked. */
  onDenied: (() => void) | null = null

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
   * Update the warp system for one frame.
   *
   * @param delta  Time step in seconds
   * @param playerPos  Current player position
   * @param worlds  All known worlds from the universe CRDT
   */
  update(
    delta: number,
    playerPos: THREE.Vector3,
    worlds: Map<string, WorldEntry>,
  ): void {
    const actions = inputManager.getActions()
    const lockOnPressed = this._pendingLockOn
    const escapePressed = this._pendingEscape
    this._pendingLockOn = false
    this._pendingEscape = false

    // ── Update candidates (distance-sorted worlds) ──
    this._updateCandidates(playerPos, worlds)

    switch (this._phase) {
      case 'idle':
        // Tick down auto-lock cooldown
        if (this._autoLockCooldown > 0) {
          this._autoLockCooldown -= delta
        }

        // J pressed → cycle to next candidate (or lock nearest if not auto-locked)
        if (lockOnPressed && this._candidates.length > 0) {
          this._lockOn(this._candidates[0])
        }

        // Auto-lock: automatically lock onto nearest candidate when idle
        if (this._autoLock && this._autoLockCooldown <= 0 && this._candidates.length > 0) {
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
        // K pressed → start charging (once warp is unlocked)
        if (actions.warp && this._lockedTarget) {
          if (this._allowed) {
            this._phase = 'charging'
            this._chargeProgress = 0
          } else if (performance.now() - this._deniedAt > 4000) {
            this._deniedAt = performance.now()
            this.onDenied?.()
          }
        }
        // Escape or target out of range → cancel lock (World Index locks have no range)
        if (escapePressed || (!this._remote && !this._isTargetInRange(playerPos))) {
          this._cancelLock()
        }
        break

      case 'charging':
        // K still held → charge up
        if (actions.warp) {
          this._chargeProgress = Math.min(1, this._chargeProgress + delta / FULL_CHARGE_TIME)
        } else {
          // K no longer held → leap if charged enough, otherwise back to locked.
          // Held state, not the release edge, so a release can never be missed.
          if (this._chargeProgress >= MIN_CHARGE_THRESHOLD && this._lockedTargetPosition) {
            this._startLeap(playerPos)
          } else {
            this._phase = 'locked'
            this._chargeProgress = 0
          }
        }
        // Escape → cancel
        if (escapePressed) {
          this._cancelLock()
        }
        break

      case 'leaping':
        // Animate the leap
        this._leapProgress = Math.min(1, this._leapProgress + delta / WARP_LEAP_DURATION)

        // Smooth ease-in-out for position interpolation
        const t = this._easeInOutCubic(this._leapProgress)
        flightController.position.lerpVectors(this._leapStartPos, this._leapEndPos, t)

        // Smoothly rotate toward target
        if (this._leapProgress < 0.5) {
          // First half: maintain starting orientation
        } else {
          // Second half: orient toward target
          const lookDir = this._leapEndPos.clone().sub(this._leapStartPos).normalize()
          const targetQuat = new THREE.Quaternion()
          const lookMatrix = new THREE.Matrix4().lookAt(
            new THREE.Vector3(),
            lookDir.negate(),
            new THREE.Vector3(0, 1, 0),
          )
          targetQuat.setFromRotationMatrix(lookMatrix)
          flightController.quaternion.slerp(targetQuat, (this._leapProgress - 0.5) * 2)
        }

        // Disable normal flight during leap
        flightController.setEnabled(false)

        // Leap complete → arrive
        if (this._leapProgress >= 1) {
          this._arrive()
        }
        break

      case 'arriving':
        // Brief pause then return to idle
        // The arrival visual is handled by WarpEffect.tsx
        this._phase = 'idle'
        flightController.setEnabled(true)
        break
    }

    // Sound: rising charge, the crack on release (Rough Draft M2). Near worlds, their music grows (the music director).
    audio.warp(this._phase, this._chargeProgress)
  }

  /** Get current warp state (for HUD/visuals). */
  getState(): WarpState {
    return {
      phase: this._phase,
      lockedTarget: this._lockedTarget,
      lockedTargetPosition: this._lockedTargetPosition,
      chargeProgress: this._chargeProgress,
      leapProgress: this._leapProgress,
      candidates: this._candidates,
      autoLock: this._autoLock,
      targetScreenPos: this._targetScreenPos,
      targetPointerAngle: this._targetPointerAngle,
      newcomer: this._newcomer,
    }
  }

  /** Cancel any active warp state. */
  cancel(): void {
    this._cancelLock()
  }

  /** Warp gate (chapter 7). Closing it mid-charge drops back to locked. */
  setAllowed(on: boolean): void {
    this._allowed = on
    if (!on && this._phase === 'charging') {
      this._phase = 'locked'
      this._chargeProgress = 0
    }
  }

  isAllowed(): boolean {
    return this._allowed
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
   * Lock onto a world anywhere in the universe (World Index "Warp"). Then the
   * usual hold-Shift charge and leap; free, no cooldown. V or Esc drops it.
   */
  lockRemote(world: WorldEntry): void {
    if (this._phase === 'leaping' || this._phase === 'arriving') return
    this._lockOn({
      world,
      scenePos: new THREE.Vector3(world.resolvedPosition.x, world.resolvedPosition.y, world.resolvedPosition.z),
    })
    this._remote = true
    this._firstSpawnDone = true
  }

  /** Used by Scene: true once after a remote leap lands. */
  consumeSnapRequest(): boolean {
    const requested = this._snapRequested
    this._snapRequested = false
    return requested
  }

  /**
   * Lock onto a world in range by id (touch: tap the planet or its radar blip).
   * False if it isn't a candidate (too far) or a leap is under way.
   */
  lockOnto(worldId: string): boolean {
    if (this._phase === 'charging' || this._phase === 'leaping' || this._phase === 'arriving') return false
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

    // Include the Aweborn Portal as a warp-able target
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
    this._chargeProgress = 0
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
    this._chargeProgress = 0
    this._leapProgress = 0
    this._remote = false
  }

  private _isTargetInRange(playerPos: THREE.Vector3): boolean {
    if (!this._lockedTargetPosition) return false
    return this._lockedTargetPosition.distanceTo(playerPos) < LOCK_ON_RANGE * 1.5
  }

  private _startLeap(playerPos: THREE.Vector3): void {
    this._phase = 'leaping'
    this._leapProgress = 0
    this._leapStartPos.copy(playerPos)
    this._leapStartQuat.copy(flightController.quaternion)

    // Calculate arrival position: offset from target, facing the target
    if (this._lockedTargetPosition) {
      const dir = playerPos.clone().sub(this._lockedTargetPosition).normalize()
      this._leapEndPos.copy(this._lockedTargetPosition).addScaledVector(dir, ARRIVAL_OFFSET)
    }

    // Zero out current velocity during leap
    flightController.velocity.set(0, 0, 0)
  }

  private _arrive(): void {
    this._phase = 'arriving'

    // Full brake — beginner-friendly: snap to destination and stop completely
    flightController.brake()

    // Reset lock state
    if (this._remote) this._snapRequested = true
    this._remote = false
    this._lockedTarget = null
    this._lockedTargetPosition = null
    this._chargeProgress = 0
    this._leapProgress = 0

    // Start auto-lock cooldown so player has a moment to orient
    this._autoLockCooldown = WarpSystem.AUTO_LOCK_COOLDOWN_TIME
  }

  private _easeInOutCubic(t: number): number {
    return t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2
  }
}

/** Singleton warp system. */
export const warpSystem = new WarpSystem()
