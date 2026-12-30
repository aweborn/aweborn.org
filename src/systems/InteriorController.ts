/**
 * Aweborn — Interior Controller (Phase 07, Interior Movement)
 *
 * Runs the shared deterministic step (`shared/sim/interior.ts`) at a fixed
 * 60 Hz from the render loop, and maps the action state to its input.
 * Default keys since 2026-12-22 (Alex's list; the same in flight; players can remap them):
 *
 *   W / S        move forward / back
 *   A / D        turn left / right
 *   Q / E        strafe left / right
 *   R / F        look up / down
 *   Mouse drag   turn and look (src/systems/MouseInputAdapter.ts)
 *   Space        jump; hold in the air = jetpack; in water = swim up
 *   C            kick / go through a portal
 *   Shift        sprint
 *
 * Touch: left stick walks (rim = sprint), right-side drag looks, JUMP button.
 * Gamepad: the yaw/pitch sticks turn and look.
 */
import type { PhysicsParams } from '@aweborn/shared/crdt-schema'
import {
  stepInterior, spawnInterior, INTERIOR_DT,
  type Box, type InteriorInput, type InteriorMods, type InteriorState,
} from '@aweborn/shared/sim/interior'
import { inputManager } from './InputManager'
import { progress } from '../stores/progressStore'

const MAX_SUBSTEPS = 4
/** How far to get from where you started, in metres, for one use of walk or sprint (the ladder's first steps). */
const STEP_DISTANCE = 3

class InteriorController {
  /** State after the latest fixed step. */
  state: InteriorState = spawnInterior()
  /** State before the latest step, for render interpolation. */
  prev: InteriorState = this.state
  /** Target third-person camera distance inside a world (presets 1–4 or pinch-to-zoom). */
  camDistGoal = 4.5
  private _acc = 0

  private _restore: Partial<InteriorState> | null = null
  /**
   * True after a reset() that used the default spawn (not a saved spot), until the
   * arrival is claimed: a world with a game puts new arrivals in its lobby (Phase 10).
   */
  freshArrival = false
  /** Changes to the step while a match is being played (its traits, a walled arena): set and cleared by lib/matchPlay. */
  mods: InteriorMods | null = null
  /** Stand still (turning and looking still work): a match's countdown and the break between rounds. */
  hold = false
  /** The camera should jump to the player on the next frame instead of gliding (set by arriveAt; Scene clears it). */
  camSnap = false

  /** The next reset() puts the player here instead of at the spawn point (returning to a saved spot). */
  restoreOnNextReset(at: Partial<InteriorState>): void {
    this._restore = at
  }

  /** Put the player at the spawn point (call on world entry). */
  reset(): void {
    const base = spawnInterior()
    if (this._restore) {
      this.state = { ...base, ...this._restore }
    } else {
      // Gentle scatter around (0, 0, 10) so crowds entering at once don't overlap on one spot
      const dx = (Math.random() - 0.5) * 4.5
      const dz = (Math.random() - 0.5) * 3.0
      this.state = { ...base, x: base.x + dx, z: base.z + dz }
    }
    this.freshArrival = !this._restore
    this._restore = null
    this.prev = this.state
    this.camDistGoal = 4.5
    this._acc = 0
  }

  /**
   * Put the player at a point, facing `face` (x/z) when given: arriving in a game's
   * lobby. A small scatter keeps a crowd from landing on one spot (`scatter` metres
   * across; 0 when whoever sent the point already spread people out).
   */
  arriveAt(at: { x: number; y: number; z: number }, face?: { x: number; z: number }, scatter = 2): void {
    const x = at.x + (Math.random() - 0.5) * scatter
    const z = at.z + (Math.random() - 0.5) * scatter
    let fx = this.state.fx
    let fz = this.state.fz
    if (face) {
      const dx = face.x - x
      const dz = face.z - z
      const len = Math.hypot(dx, dz)
      if (len > 0.01) { fx = dx / len; fz = dz / len }
    }
    this.state = { ...this.state, x, y: at.y, z, vx: 0, vy: 0, vz: 0, fx, fz, pitch: 0, grounded: true }
    this.prev = this.state
    this._acc = 0
    this.camSnap = true
  }

  /**
   * Pinch-to-zoom camera distance in/out continuously across [3, 20].
   * `scaleFactor < 1` zooms in (spread fingers); `scaleFactor > 1` zooms out (pinch fingers).
   */
  zoomBy(scaleFactor: number): void {
    if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) return
    this.camDistGoal = Math.max(3, Math.min(20, this.camDistGoal * scaleFactor))
  }

  /**
   * Raise the player's feet to `y` if they're below it (terrain appeared under them).
   * Terrain boxes only let you step up ~1 voxel, so someone inside a 3-voxel ground
   * would otherwise be shoved sideways along its edge and be unable to walk anywhere.
   */
  liftTo(y: number): void {
    if (this.state.y >= y) return
    this.state = { ...this.state, y, vy: 0, grounded: true }
    this.prev = this.state
  }

  readInput(): InteriorInput {
    const a = inputManager.getActions()
    const b = (v: boolean) => (v ? 1 : 0)
    const go = this.hold ? 0 : 1
    // Action names come from the flight map and mean the same here (brake = jump, warp = sprint)
    return {
      move: go * Math.max(-1, Math.min(1, b(a.thrust) - b(a.reverse) + inputManager.getAxis('moveY'))),
      strafe: go * Math.max(-1, Math.min(1, b(a.strafeRight) - b(a.strafeLeft) + inputManager.getAxis('moveX'))),
      turn: Math.max(-1, Math.min(1, b(a.yawRight) - b(a.yawLeft) + inputManager.getAxis('yaw') + inputManager.getAxis('lookYaw'))),
      look: Math.max(-1, Math.min(1, b(a.pitchUp) - b(a.pitchDown) + inputManager.getAxis('pitch') + inputManager.getAxis('lookPitch'))),
      jump: a.brake && !this.hold,
      sprint: a.warp,
    }
  }

  /**
   * Advance by a frame's delta. Returns the interpolation factor (0..1)
   * between `prev` and `state` for smooth rendering.
   */
  update(delta: number, physics: PhysicsParams, boxes: readonly Box[], halfExtent?: number): number {
    this._acc += Math.min(delta, 0.1)
    const input = this.readInput()
    let n = 0
    while (this._acc >= INTERIOR_DT && n < MAX_SUBSTEPS) {
      this.prev = this.state
      this.state = stepInterior(this.state, input, physics, boxes, INTERIOR_DT, halfExtent, this.mods ?? undefined)
      this.noteSteps(input)
      this._acc -= INTERIOR_DT
      n++
    }
    if (n === MAX_SUBSTEPS) this._acc = 0
    return this._acc / INTERIOR_DT
  }

  /**
   * The ladder's first steps (Phase 11: walk, sprint, jump), seen where they happen. Walk and
   * sprint count how far the player has got from where they started (Alex, play test
   * 2026-12-29): a straight-line distance, so stepping forward and back, or pushing against a
   * wall, teaches nothing. Walk starts where the stick or keys were first held; sprint starts
   * where sprinting began and starts again when it is let go. A jump counts when the feet
   * leave the ground on the jump input.
   */
  private noteSteps(input: InteriorInput): void {
    const { x, z } = this.state
    if (Math.hypot(x - this.prev.x, z - this.prev.z) > 1) { // an arrival or a snap, not a step
      this._walkFrom = this._sprintFrom = null
      return
    }
    const moving = input.move !== 0 || input.strafe !== 0
    if (moving) {
      this._walkFrom ??= { x: this.prev.x, z: this.prev.z }
      if (Math.hypot(x - this._walkFrom.x, z - this._walkFrom.z) >= STEP_DISTANCE) { this._walkFrom = { x, z }; progress.use('walk') }
    }
    if (moving && input.sprint) {
      this._sprintFrom ??= { x: this.prev.x, z: this.prev.z }
      if (Math.hypot(x - this._sprintFrom.x, z - this._sprintFrom.z) >= STEP_DISTANCE) { this._sprintFrom = { x, z }; progress.use('sprint') }
    } else {
      this._sprintFrom = null
    }
    if (input.jump && this.prev.grounded && !this.state.grounded && this.state.vy > 0) progress.use('jump')
  }
  private _walkFrom: { x: number; z: number } | null = null
  private _sprintFrom: { x: number; z: number } | null = null
}

export const interiorController = new InteriorController()
