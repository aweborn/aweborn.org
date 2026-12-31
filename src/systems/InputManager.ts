/**
 * Aweborn — Input Manager
 *
 * Unified keyboard-first input system. Captures key events and exposes
 * an action state object. All other input methods (gamepad, touch)
 * translate to this action map.
 *
 * Two contexts:
 *  - UNIVERSE: flying through the star map
 *  - WORLD:    inside a world interior
 *
 * Usage:
 *   import { inputManager, useInput } from '../systems/InputManager'
 *   const actions = useInput()  // in a React component
 *   // or
 *   inputManager.getActions()   // outside React
 */

// ── Action Types ─────────────────────────────────────────────────────

import { BINDING_DEFS } from '@aweborn/shared/keybindings'
import { useKeybindingStore } from '../stores/keybindingStore'

export type InputContext = 'universe' | 'world'

/**
 * All possible player actions.
 * The same physical keys map to different semantic actions
 * depending on the context.
 */
export interface ActionState {
  // Key comments are the defaults (shared/keybindings.ts); players can remap them.
  // ── Movement ──
  thrust: boolean        // W
  reverse: boolean       // S
  yawLeft: boolean       // A (turn left, in space and in a world)
  yawRight: boolean      // D
  strafeLeft: boolean    // Q
  strafeRight: boolean   // E
  pitchUp: boolean       // Space (nose up); world: R (look up)
  pitchDown: boolean     // C; world: F (look down)
  rollLeft: boolean      // ← (space only)
  rollRight: boolean     // →
  brake: boolean         // R; world: Space (jump)
  moveUp: boolean        // (no key)
  moveDown: boolean      // (no key)

  // ── Camera ──
  cameraClose: boolean   // 1
  cameraMedium: boolean  // 2
  cameraFar: boolean     // 3
  cameraCinematic: boolean // 4
  lockBehind: boolean    // Z
  freeLook: boolean      // X
  lookBehind: boolean    // L
  gravityToggle: boolean // G
  autoOrient: boolean    // T

  // ── Interaction ──
  interact: boolean      // F (enter a world); world: C (kick / portal)
  lockOn: boolean        // V
  sprint: boolean        // Shift (inside a world)
  scan: boolean          // B

  // ── Star Mod Slots ──
  modTrail: boolean      // U
  modAura: boolean       // I
  modShape: boolean      // O
  modEmote: boolean      // P

  // ── System ──
  worldIndex: boolean    // M ("think Map"; the panel toggles itself)
  escape: boolean        // Escape
}

/** A snapshot of which actions were just pressed this frame. */
export interface ActionEvents {
  justPressed: Set<keyof ActionState>
  justReleased: Set<keyof ActionState>
}

/**
 * Analog steering and look axes, each in -1..1. Fed by sticks (touch, gamepad)
 * and mouse drags; the keyboard stays digital. yaw/lookYaw: + = turn right. pitch/lookPitch: + = nose/look up.
 */
export type AxisName = 'yaw' | 'pitch' | 'moveX' | 'moveY' | 'lookYaw' | 'lookPitch'
/** Each analog source writes its own slot, so an idle gamepad can't zero a touch stick or a mouse drag. */
export type AxisSource = 'touch' | 'gamepad' | 'mouse'

/**
 * Deadzone + response curve for a raw stick value in -1..1.
 * Rescales past the deadzone, then raises to `exponent` so small
 * deflections turn slowly and full deflection still reaches full rate.
 */
export function shapeAxis(value: number, deadzone: number, exponent = 2): number {
  const mag = Math.abs(value)
  if (mag <= deadzone) return 0
  const t = Math.min(1, (mag - deadzone) / (1 - deadzone))
  return Math.sign(value) * Math.pow(t, exponent)
}

// ── Key → Action Mapping ─────────────────────────────────────────────

/**
 * Maps physical keys to action names, from the player's keybindings (the
 * Keys & controls panel; defaults live in shared/keybindings.ts). Rebuilt
 * when they change and when the context switches, so a key that means one
 * thing in flight and another in a world resolves to the right action.
 *
 * In WORLD context the same action names are kept; the FlightController /
 * InteriorController interprets them differently.
 */
function buildKeyMap(ctx: InputContext): Map<string, keyof ActionState> {
  const map = new Map<string, keyof ActionState>()
  const bindings = useKeybindingStore.getState().bindings
  for (const def of BINDING_DEFS) {
    // UI-only shortcuts (panels, carry, chat) have no ActionState slot: their components listen themselves.
    const action = def.action ?? def.id
    if (!ACTION_IDS.has(action) || !def.contexts.includes(ctx)) continue
    const code = bindings[def.id]
    if (code) map.set(code, action as keyof ActionState)
  }
  map.set('Escape', 'escape') // fixed, never remappable
  return map
}

/** Every bound key stops the browser acting on it too (page scroll on Space, quick-find …). Escape keeps its default. */
function shouldPreventDefault(code: string, map: Map<string, keyof ActionState>): boolean {
  return code !== 'Escape' && map.has(code)
}

// ── Input Manager Singleton ──────────────────────────────────────────

function createEmptyState(): ActionState {
  return {
    thrust: false,
    brake: false,
    pitchUp: false,
    pitchDown: false,
    yawLeft: false,
    yawRight: false,
    rollLeft: false,
    rollRight: false,
    reverse: false,
    strafeLeft: false,
    strafeRight: false,
    moveUp: false,
    moveDown: false,
    cameraClose: false,
    cameraMedium: false,
    cameraFar: false,
    cameraCinematic: false,
    lockBehind: false,
    freeLook: false,
    lookBehind: false,
    gravityToggle: false,
    autoOrient: false,
    interact: false,
    lockOn: false,
    sprint: false,
    scan: false,
    modTrail: false,
    modAura: false,
    modShape: false,
    modEmote: false,
    worldIndex: false,
    escape: false,
  }
}

/** Names of every real ActionState slot (the rest of the binding ids are UI shortcuts). */
const ACTION_IDS: ReadonlySet<string> = new Set(Object.keys(createEmptyState()))

class InputManager {
  private _keyMap = buildKeyMap('universe')
  private _unsubscribeBindings: (() => void) | null = null
  private _state: ActionState = createEmptyState()
  private _prevState: ActionState = createEmptyState()
  private _context: InputContext = 'universe'
  private _enabled = true
  private _initialized = false
  private _justPressed = new Set<keyof ActionState>()
  private _justReleased = new Set<keyof ActionState>()
  private _axes: Record<AxisSource, Record<AxisName, number>> = {
    touch: { yaw: 0, pitch: 0, moveX: 0, moveY: 0, lookYaw: 0, lookPitch: 0 },
    gamepad: { yaw: 0, pitch: 0, moveX: 0, moveY: 0, lookYaw: 0, lookPitch: 0 },
    mouse: { yaw: 0, pitch: 0, moveX: 0, moveY: 0, lookYaw: 0, lookPitch: 0 },
  }

  /** Combined analog value for an axis across all sources, clamped to -1..1. */
  getAxis(axis: AxisName): number {
    const v = this._axes.touch[axis] + this._axes.gamepad[axis] + this._axes.mouse[axis]
    return Math.max(-1, Math.min(1, v))
  }

  /** Set an analog axis from an adapter. Ignored while input is disabled. */
  setAxis(axis: AxisName, value: number, source: AxisSource): void {
    if (!this._enabled) return
    this._axes[source][axis] = Math.max(-1, Math.min(1, value))
  }

  private _clearAxes(): void {
    for (const src of Object.values(this._axes)) {
      src.yaw = 0
      src.pitch = 0
      src.moveX = 0
      src.moveY = 0
      src.lookYaw = 0
      src.lookPitch = 0
    }
  }

  /** Bind keyboard listeners. Call once on app mount. */
  init(): void {
    if (this._initialized) return
    this._initialized = true

    // Remaps apply live, and drop any key held under the old mapping.
    this._unsubscribeBindings = useKeybindingStore.subscribe((s, prev) => {
      if (s.bindings === prev.bindings) return
      this._keyMap = buildKeyMap(this._context)
      this._state = createEmptyState()
    })

    window.addEventListener('keydown', this._onKeyDown)
    window.addEventListener('keyup', this._onKeyUp)
    // Prevent stuck keys when window loses focus
    window.addEventListener('blur', this._onBlur)
  }

  /** Clean up listeners. */
  destroy(): void {
    this._unsubscribeBindings?.()
    this._unsubscribeBindings = null
    window.removeEventListener('keydown', this._onKeyDown)
    window.removeEventListener('keyup', this._onKeyUp)
    window.removeEventListener('blur', this._onBlur)
    this._initialized = false
  }

  /** Get the current held-state for all actions. */
  getActions(): Readonly<ActionState> {
    return this._state
  }

  /** Get just-pressed / just-released events for this frame. */
  getEvents(): ActionEvents {
    return {
      justPressed: this._justPressed,
      justReleased: this._justReleased,
    }
  }

  /** Call at the START of each frame to compute press/release edges. */
  beginFrame(): void {
    this._justPressed.clear()
    this._justReleased.clear()

    for (const key of Object.keys(this._state) as (keyof ActionState)[]) {
      if (this._state[key] && !this._prevState[key]) {
        this._justPressed.add(key)
      }
      if (!this._state[key] && this._prevState[key]) {
        this._justReleased.add(key)
      }
    }

    // Copy current → prev for next frame
    Object.assign(this._prevState, this._state)
  }

  /** Switch input context (universe flight ↔ world interior). */
  setContext(ctx: InputContext): void {
    this._context = ctx
    this._keyMap = buildKeyMap(ctx)
    // Reset all held keys on context switch to prevent sticky inputs
    this._state = createEmptyState()
    this._clearAxes()
  }

  getContext(): InputContext {
    return this._context
  }

  /** Enable/disable input processing (e.g., when modals are open). */
  setEnabled(enabled: boolean): void {
    this._enabled = enabled
    if (!enabled) {
      this._state = createEmptyState()
      this._clearAxes()
    }
  }

  isEnabled(): boolean {
    return this._enabled
  }

  /**
   * Set an action state from an external adapter (touch/gamepad).
   * This allows non-keyboard input sources to inject actions.
   */
  setAction(action: keyof ActionState, value: boolean): void {
    if (!this._enabled) return
    this._state[action] = value
  }

  /** Clear all action states — used by adapters on disconnect/cleanup. */
  clearAllActions(): void {
    this._state = createEmptyState()
    this._clearAxes()
  }

  // ── Private handlers ──

  private _onKeyDown = (e: KeyboardEvent): void => {
    if (!this._enabled) return
    // Don't capture when user is typing in an input/textarea
    if (this._isTypingTarget(e.target)) return

    const action = this._keyMap.get(e.code)
    if (action) {
      if (shouldPreventDefault(e.code, this._keyMap)) {
        e.preventDefault()
      }
      this._state[action] = true
    }
  }

  private _onKeyUp = (e: KeyboardEvent): void => {
    if (!this._enabled) return

    const action = this._keyMap.get(e.code)
    if (action) {
      this._state[action] = false
    }
  }

  private _onBlur = (): void => {
    // Release all keys when window loses focus
    this._state = createEmptyState()
    this._clearAxes()
  }

  /** Check if the event target is an input field. */
  private _isTypingTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof HTMLElement)) return false
    const tag = target.tagName
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
  }
}

/** Singleton input manager — shared across all systems. */
export const inputManager = new InputManager()
