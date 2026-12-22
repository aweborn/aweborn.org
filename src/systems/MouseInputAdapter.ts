/**
 * Aweborn — Mouse Input Adapter (desktop, 2026-12-22)
 *
 * The mouse half of the WASD layout (Alex: "It needs to be wasd based and use
 * something akin to games like fortnite or minecraft"):
 *
 *  - Hold a mouse button on the scene and drag: steer the star in space,
 *    turn and look inside a world. Drag right = turn right, drag up = look up
 *    (the same way round as a finger on a phone).
 *  - Click a world in space (no drag): lock on to it, like a tap.
 *  - Wheel: zoom the camera in and out.
 *
 * It is a drag, not a captured pointer: Escape already leaves a world and
 * closes panels, and the HUD is full of things to click, so the cursor stays
 * free. A drag is an amount of turn; the sims take rates in −1..1, so the
 * turn asked for is paid out at the sim's own turn rate over the next frames
 * (the same scheme as the touch drag in TouchInputAdapter).
 */
import { inputManager } from './InputManager'
import { cameraController } from './CameraController'
import { interiorController } from './InteriorController'
import { warpSystem } from './WarpSystem'
import { pickWorldAt } from './tapTargeting'
import { TURN_RATE, LOOK_RATE } from '@aweborn/shared/sim/interior'
import { FLIGHT_TURN_RATE } from '@aweborn/shared/sim/flight'

/** Radians of turn per pixel of mouse travel. */
export const MOUSE_RAD_PER_PX = 0.004
/** The most turn (radians) a drag can leave waiting, so a wild flick doesn't keep spinning after the hand stops. */
const MAX_PENDING = 0.6
/** A press that moves less than this (px) and ends within CLICK_MAX_MS is a click, not a drag. */
const CLICK_MAX_MOVE_PX = 5
const CLICK_MAX_MS = 350
/** Wheel: one notch (deltaY 100) zooms by about 10%. */
const WHEEL_ZOOM_PER_PX = 0.001

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v))

class MouseInputAdapter {
  private _active = false
  private _rafId = 0
  private _lastTick = 0
  private _drag: { id: number; x: number; y: number; startX: number; startY: number; t: number; moved: boolean } | null = null
  private _yawPending = 0
  private _pitchPending = 0
  private _driving = false

  activate(): void {
    if (this._active) return
    this._active = true
    window.addEventListener('pointerdown', this._onDown)
    window.addEventListener('pointermove', this._onMove)
    window.addEventListener('pointerup', this._onUp)
    window.addEventListener('pointercancel', this._onUp)
    window.addEventListener('blur', this._end)
    window.addEventListener('wheel', this._onWheel, { passive: true })
    window.addEventListener('contextmenu', this._onContextMenu)
    this._lastTick = performance.now()
    this._rafId = requestAnimationFrame(this._tick)
  }

  deactivate(): void {
    if (!this._active) return
    this._active = false
    window.removeEventListener('pointerdown', this._onDown)
    window.removeEventListener('pointermove', this._onMove)
    window.removeEventListener('pointerup', this._onUp)
    window.removeEventListener('pointercancel', this._onUp)
    window.removeEventListener('blur', this._end)
    window.removeEventListener('wheel', this._onWheel)
    window.removeEventListener('contextmenu', this._onContextMenu)
    cancelAnimationFrame(this._rafId)
    this._end()
  }

  /** Only presses that land on the 3D scene count; the HUD and panels keep their clicks. */
  private _isSceneTarget(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('.canvas-container') !== null
  }

  private _onDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || this._drag || (e.button !== 0 && e.button !== 2)) return
    if (!this._isSceneTarget(e.target)) return
    this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, t: performance.now(), moved: false }
    // Keep getting moves when the cursor leaves the canvas mid-drag (over the HUD, off the window)
    try { (e.target as Element).setPointerCapture(e.pointerId) } catch { /* already gone */ }
  }

  private _onMove = (e: PointerEvent): void => {
    const d = this._drag
    if (!d || e.pointerId !== d.id) return
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) <= CLICK_MAX_MOVE_PX) return
      d.moved = true
      d.x = e.clientX
      d.y = e.clientY
      return
    }
    this._yawPending = Math.max(-MAX_PENDING, Math.min(MAX_PENDING, this._yawPending + (e.clientX - d.x) * MOUSE_RAD_PER_PX))
    this._pitchPending = Math.max(-MAX_PENDING, Math.min(MAX_PENDING, this._pitchPending - (e.clientY - d.y) * MOUSE_RAD_PER_PX)) // drag up = look up
    d.x = e.clientX
    d.y = e.clientY
  }

  private _onUp = (e: PointerEvent): void => {
    const d = this._drag
    if (!d || e.pointerId !== d.id) return
    const click = !d.moved && e.type === 'pointerup' && e.button === 0 && performance.now() - d.t <= CLICK_MAX_MS
    this._end()
    if (click && inputManager.getContext() === 'universe' && inputManager.isEnabled()) {
      const id = pickWorldAt(e.clientX, e.clientY)
      if (id) warpSystem.lockOnto(id)
    }
  }

  /** Let go: the turn stops with the hand, like releasing a key. */
  private _end = (): void => {
    this._drag = null
    this._yawPending = 0
    this._pitchPending = 0
    if (this._driving) {
      this._driving = false
      inputManager.setAxis('yaw', 0, 'mouse')
      inputManager.setAxis('pitch', 0, 'mouse')
    }
  }

  private _onWheel = (e: WheelEvent): void => {
    if (!this._isSceneTarget(e.target) || !inputManager.isEnabled()) return
    const factor = Math.exp(Math.max(-300, Math.min(300, e.deltaY)) * WHEEL_ZOOM_PER_PX) // wheel down = zoom out
    if (inputManager.getContext() === 'world') interiorController.zoomBy(factor)
    else cameraController.zoomBy(factor)
  }

  /** A right-button drag steers too, so the browser's menu stays shut over the scene. */
  private _onContextMenu = (e: MouseEvent): void => {
    if (this._isSceneTarget(e.target)) e.preventDefault()
  }

  private _tick = (now: number): void => {
    if (!this._active) return
    const dt = Math.min((now - this._lastTick) / 1000, 0.1)
    this._lastTick = now
    if (this._drag?.moved && dt > 0) {
      const inWorld = inputManager.getContext() === 'world'
      const yawStep = (inWorld ? TURN_RATE : FLIGHT_TURN_RATE) * dt
      const pitchStep = (inWorld ? LOOK_RATE : FLIGHT_TURN_RATE) * dt
      const yaw = clamp1(this._yawPending / yawStep)
      const pitch = clamp1(this._pitchPending / pitchStep)
      this._yawPending -= yaw * yawStep
      this._pitchPending -= pitch * pitchStep
      inputManager.setAxis('yaw', yaw, 'mouse')
      inputManager.setAxis('pitch', pitch, 'mouse')
      this._driving = true
    }
    this._rafId = requestAnimationFrame(this._tick)
  }
}

export const mouseInputAdapter = new MouseInputAdapter()
