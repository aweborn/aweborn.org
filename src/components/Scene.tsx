import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadInterior, loadSceneEffects } from '../lib/lateCode'
import { Quiet } from './Quiet'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { serverNow } from '../lib/serverClock'
import { PerformanceMonitor, Preload } from '@react-three/drei'
import * as THREE from 'three'
import { Environment } from './Environment'
import { DonationPortal } from './DonationPortal'
import { UniverseWorlds } from './UniverseWorlds'
import { PlayerStars } from './PlayerStars'
import { PlayerOrb, triggerSlingshotPulse } from './PlayerOrb'
import { ArrivalEffect } from './ArrivalEffect'
import { GravityFieldLines } from './GravityFieldLines'
import { SlingshotArc } from './SlingshotArc'
import { PortalBeacon } from './PortalBeacon'
import { useUniverseStore } from '../stores/universeStore'
import { gpu, SOFTWARE_DPR } from '../lib/gpu'
import { RETURN_PORTAL_XZ, ORIGIN_POSITION, ORIGIN_WORLD_ID, ORIGIN_WORLD_ENTRY, isAdultWorld } from '@aweborn/shared/crdt-schema'
import { ORIGIN_FIXTURES, WELL_RADIUS, WELL_RIM_HEIGHT, originFixtureAt } from '@aweborn/shared/origin-interior'
import { useLastCard } from '../lib/lastCard'
import { companyShown } from '@aweborn/shared/firstlight'
import { useOriginStore } from '../stores/originStore'
import { teacherAt } from '@aweborn/shared/teachers'
import { doorOpen } from '../lib/door'
import { canEditHere, canMoveHere, closedToMe } from '../lib/worldActor'
import { cameraClipFraction } from '@aweborn/shared/cameraClip'
import { useChatStore } from '../stores/chatStore'
import { useWorldStore, kickObject, settleObject, moveObject, duplicateObject, recolorObject } from '../stores/worldStore'
import { interiorController } from '../systems/InteriorController'
import { useModelShapes, modelColliders } from '../stores/modelShapes'
import { cleanLife } from '@aweborn/shared/life'
import { lobbyFloor } from '@aweborn/shared/game'
import { useLobbyBox } from '../lib/game'
import { useMatchStore } from '../lib/match'
import { collidersFor, carryTarget, kickTarget, kickVelocity, trajectoryAt, KICK_SETTLE_SEC, KICK_ORPHAN_SEC, type Box } from '@aweborn/shared/sim/interior'
import { aimAt, kickPath, livePosition, localCarry, roamOffset, roams } from '../stores/livePosition'
import { usePlannerStore } from '../stores/plannerStore'
import { usePhotoStore } from '../stores/photoStore'
import { CARD_PHOTO } from '@aweborn/shared/cards'
import { chunksAround, placeOnTerrain, sameTerrainShape, halfExtentOf, COLLIDE_RADIUS, useTerrainEditsRev } from '../stores/worldVoxels'
import { usePlayerChunk } from '../hooks/usePlayerChunk'
import { useAtmosphere } from '../hooks/useAtmosphere'
import { usePresence, getPresenceState } from '../hooks/usePresence'
import { ChatBubble } from './ChatBubble'
import { NameTag } from './NameTag'
import { ghostCam } from './match/GhostCamera'
import { inputManager } from '../systems/InputManager'
import { flightController } from '../systems/FlightController'
import { cameraController } from '../systems/CameraController'
import { gravitySystem } from '../systems/GravitySystem'
import { targetLock } from '../systems/TargetLock'
import { newcomerCanGo, onScreen, pointerAngle } from '@aweborn/shared/targetPointer'
import { MusicDriver } from './MusicDriver'
import { sceneHints, setPickCamera } from '../systems/tapTargeting'
import { teleportSystem } from '../systems/TeleportSystem'
import { starModSlots } from '../systems/StarModSlots'
import { touchInputAdapter } from '../systems/TouchInputAdapter'
import { gamepadInputAdapter } from '../systems/GamepadInputAdapter'
import { mouseInputAdapter } from '../systems/MouseInputAdapter'
import { TouchInputAdapter } from '../systems/TouchInputAdapter'
import { SolidificationWave } from '../effects/SolidificationWave'
import { ShootingStars } from '../effects/ShootingStars'
import { useQualityStore, useQualityTier } from '../stores/qualityStore'
import { matchesBinding } from '../stores/keybindingStore'
import {
  useHeldItemStore,
  placeEquippedItem,
  snapCarriedBlock,
  snapSpot,
  useSnapStore,
  CARRY_TOGGLE_EVENT,
  PLACE_HELD_EVENT,
  HELD_ADJUST_EVENT,
  HELD_RECOLOR_EVENT,
  type HeldAdjustKind,
  viewAim,
} from '../stores/heldItemStore'
import { snapQuarterTurn, snapTurnStep } from '@aweborn/shared/library'
import { progress, useProgressStore } from '../stores/progressStore'
import { leashNow, noteLeashed } from '../systems/leash'
// Slingshot impulse multiplier (scales the velocity burst on slingshot exit,
// applied once per pass) now lives in the shared sim; imported for the log line.
import { SLINGSHOT_IMPULSE_MULTIPLIER } from '@aweborn/shared/sim/flight'

// Bloom and vignette: their library loads after the scene is up (SceneEffects.tsx)
const SceneEffects = lazy(loadSceneEffects)
// Everything inside a world (terrain, models, pictures and sounds, matches, the story stone) and
// the model loader it needs: a chunk of its own, since a player who starts in space needs none of
// it to see space. Asked for on stepping into a world; App warms it once the scene is up.
const WorldInterior = lazy(() => loadInterior().then((m) => ({ default: m.WorldInterior })))
const MakingOfStone = lazy(() => loadInterior().then((m) => ({ default: m.MakingOfStone })))

// ── Module-level slingshot visual state ──
// Shared between FlightSystem (writer) and SlingshotArc/UniverseView (reader)
// These update every frame in useFrame, so they can't be React props.
export let _slingshotActive = false
export let _slingshotWorldPos: THREE.Vector3 | null = null

interface SceneProps {
  onProgress: (progress: number) => void
}

/**
 * Flight System — runs the input → lock-on → flight → gravity → camera pipeline
 * each frame inside the R3F render loop.
 *
 * This is a headless component (no JSX output) that drives the player's
 * movement and camera position.
 */
function FlightSystem() {
  const { camera } = useThree()
  const worlds = useUniverseStore((s) => s.worlds)
  const activeWorldId = useUniverseStore((s) => s.activeWorldId)
  const updatePlayerState = useUniverseStore((s) => s.updatePlayerState)
  const setCameraPosition = useUniverseStore((s) => s.setCameraPosition)

  const { updatePosition } = usePresence()

  const isInWorld = activeWorldId !== null
  const hasSnapped = useRef(false)

  // Initialize input manager + adapters on mount
  useEffect(() => {
    inputManager.init()

    // Auto-activate touch adapter on touch devices
    if (TouchInputAdapter.isSupported()) {
      touchInputAdapter.activate()
    }

    // Always activate gamepad adapter (auto-detects connection)
    gamepadInputAdapter.activate()

    // Desktop mouse: drag to steer / look, click a world to lock on, wheel to zoom
    mouseInputAdapter.activate()

    return () => {
      inputManager.destroy()
      touchInputAdapter.deactivate()
      gamepadInputAdapter.deactivate()
      mouseInputAdapter.deactivate()
    }
  }, [])

  // Handle context switching
  useEffect(() => {
    if (isInWorld) {
      inputManager.setContext('world')
      flightController.setEnabled(false)
      targetLock.cancel() // Drop the lock on world entry
    } else {
      inputManager.setContext('universe')
      flightController.setEnabled(true)
      cameraController.reset()
      hasSnapped.current = false
    }
  }, [isInWorld])

  // Until a player has visited a world, the lock skips Origin (shared/targetPointer.ts)
  useEffect(() => {
    const sync = () => {
      const view = useProgressStore.getState().view
      // Until a player has been inside a world other than Origin, the lock skips Origin (shared/targetPointer.ts).
      // Origin itself counts as a visit since 2026-12-31, so the count alone no longer says it
      targetLock.setNewcomer(view != null && (view.newcomer ?? view.stats.visits === 0))
    }
    sync()
    // …and only for a world they can enter (not 18+ behind a closed door) and reach (inside the cradle)
    targetLock.newcomerCanGo = (w) => {
      // From the centre of the leash that holds them: Origin, or the world their card opened (shared/leash.ts)
      const leash = leashNow(flightController.position)
      const from = leash.center ?? ORIGIN_POSITION
      return newcomerCanGo(
        {
          adult: isAdultWorld(w),
          distanceFromLeash: Math.hypot(w.resolvedPosition.x - from.x, w.resolvedPosition.y - from.y, w.resolvedPosition.z - from.z),
        },
        doorOpen(),
        leash.radius,
      )
    }
    const unsub = useProgressStore.subscribe(sync)
    return unsub
  }, [])

  /**
   * Fixed physics timestep (seconds).
   * Physics runs at 60Hz regardless of framerate for deterministic behavior.
   * Camera and visuals still update every render frame for smoothness.
   */
  const PHYSICS_DT = 1 / 60
  const MAX_SUBSTEPS = 4 // safety cap to prevent spiral-of-death at very low fps
  const physicsAccumulator = useRef(0)
  // Progress (M3): how long thrust / steering has been held, and edges for brake + approach
  const skillHold = useRef({ thrust: 0, steer: 0, brake: false, thrusting: false, canEnter: false })
  const prevPos = useRef(new THREE.Vector3())

  useFrame((state, delta) => {
    // Process input edge events at frame start
    inputManager.beginFrame()

    // ── Star mod slots (always process, even in world) ──
    starModSlots.update()

    if (!isInWorld) {
      sceneHints.hasTargetObject = false
      sceneHints.isCarryingObject = false
      sceneHints.hasHeldItem = false
    }
    if (isInWorld) {
      return // Flight is disabled inside worlds (InteriorSystem updates sceneHints.canEnter)
    }
    setPickCamera(state.camera) // touch: tap a planet to lock on

    // Latch J / Esc for the fixed-step lock logic below (a frame may have 0..4 steps)
    targetLock.captureInput()

    // ── Fixed-timestep physics accumulator ──
    // Accumulate frame time, then step the shared deterministic sim
    // (shared/sim/flight.ts, Phase 09 9A) in fixed 60 Hz ticks: the same
    // step the server will replay. Gravity, approach drag, the dead zone,
    // slingshots and the beginner leash all happen inside it.
    physicsAccumulator.current += Math.min(delta, 0.1) // clamp to prevent huge jumps on tab-refocus
    prevPos.current.copy(flightController.position)
    const speedSqBefore = flightController.velocity.lengthSq()
    let substeps = 0
    const leash = leashNow(flightController.position)
    const simWorld = gravitySystem.simWorld(worlds, leash.radius, leash.center)
    const input = flightController.sampleInput() // actions don't change within a frame
    let gravResult = gravitySystem.calculate(
      flightController.position,
      flightController.velocity,
      worlds,
    )
    let slingshotImpulse = false
    let leashed = false

    while (physicsAccumulator.current >= PHYSICS_DT && substeps < MAX_SUBSTEPS) {
      // Lock-on: which worlds are in range, and the keys that pick one
      targetLock.update(flightController.position, worlds)

      // Flight physics
      const info = flightController.step(input, simWorld)
      if (info) {
        gravResult = gravitySystem.resultFrom(info.gravity, simWorld, worlds)
        slingshotImpulse ||= info.slingshotImpulse
        leashed ||= info.leashed
      }

      physicsAccumulator.current -= PHYSICS_DT
      substeps++
    }

    // ── Beginner cradle (M3c): the pull ran in the sim; tell them why ──
    if (leashed) noteLeashed(leash.center !== null)

    // ── Camera (per-frame for smooth visuals; snap on first frame + after teleports) ──
    const teleportSnap = teleportSystem.consumeSnapRequest()
    if (!hasSnapped.current || teleportSnap) {
      cameraController.snapToTarget(camera, flightController.position, flightController.quaternion)
      hasSnapped.current = true
    } else {
      cameraController.update(
        delta,
        camera,
        flightController.position,
        flightController.quaternion,
        flightController.velocity,
      )
    }

    // ── Project locked target to screen space (for crosshair tracking) ──
    const lockState = targetLock.getState()
    const lockPos = lockState.lockedTargetPosition
    if (lockPos && lockState.phase === 'locked') {
      const projected = lockPos.clone().project(camera)
      // projected.x/y are in NDC (-1 to 1), convert to CSS percentages
      const screenX = (projected.x * 0.5 + 0.5) * 100
      const screenY = (-projected.y * 0.5 + 0.5) * 100
      // Only show if target is in front of the camera (z < 1)
      if (projected.z < 1) {
        targetLock.setTargetScreenPos({ x: screenX, y: screenY })
      } else {
        targetLock.setTargetScreenPos(null)
      }
      // Out of view (off the screen or behind): an arrow at the edge says which way to turn
      if (onScreen(screenX, screenY, projected.z < 1)) {
        targetLock.setTargetPointerAngle(null)
      } else {
        const inCamera = projected.copy(lockPos).applyMatrix4(camera.matrixWorldInverse)
        targetLock.setTargetPointerAngle(pointerAngle(inCamera.x, inCamera.y))
      }
    } else {
      targetLock.setTargetScreenPos(null)
      targetLock.setTargetPointerAngle(null)
    }

    // ── Update stores ──
    const pos = flightController.position
    const vel = flightController.velocity
    const rot = flightController.quaternion

    updatePlayerState(
      { x: pos.x, y: pos.y, z: pos.z },
      { x: vel.x, y: vel.y, z: vel.z },
      { x: rot.x, y: rot.y, z: rot.z, w: rot.w },
      flightController.getState().speed,
    )

    setCameraPosition({ x: pos.x, y: pos.y, z: pos.z })

    // ── Broadcast presence ──
    updatePosition(
      { x: pos.x, y: pos.y, z: pos.z },
      { x: vel.x, y: vel.y, z: vel.z },
      activeWorldId,
    )

    // ── Gravity toggle (G key) ──
    const events = inputManager.getEvents()
    if (events.justPressed.has('gravityToggle')) {
      flightController.toggleGravity()
      progress.use('drive')
    }

    // ── Progress (M3): piloting skills + distance flown (teleports excluded) ──
    {
      const a = inputManager.getActions()
      const hold = skillHold.current
      const dt = Math.min(delta, 0.1)
      hold.thrust = a.thrust || a.reverse ? hold.thrust + dt : 0
      if (hold.thrust >= 0.6) { progress.use('move'); hold.thrust = 0 }
      const steering = a.yawLeft || a.yawRight || a.pitchUp || a.pitchDown ||
        inputManager.getAxis('yaw') !== 0 || inputManager.getAxis('pitch') !== 0
      hold.steer = steering ? hold.steer + dt : 0
      if (hold.steer >= 0.4) { progress.use('steer'); hold.steer = 0 }
      // Stopping counts two ways: the brake (keys, gamepad), or letting go of thrust while
      // flying in DRIVE, which stops the star. The touch THRUST button has no brake
      // (2026-12-21), so the second is how a phone player learns it.
      const thrusting = a.thrust || a.reverse
      const letGo = hold.thrusting && !thrusting && speedSqBefore > 4 && !flightController.getState().gravityEnabled
      if ((a.brake && !hold.brake && speedSqBefore > 4) || letGo) progress.use('brake')
      hold.brake = a.brake
      hold.thrusting = thrusting
      progress.flightFrame(dt, flightController.position, teleportSnap, prevPos.current)
    }

    // ── Slingshot event (VFX + mana hook; the velocity impulse is in the sim, once per pass) ──
    if (gravResult.slingshotEvent && flightController.isGravityEnabled()) {
      const { worldId, speed, boostFactor } = gravResult.slingshotEvent
      if (slingshotImpulse) {
        const impulse = speed * (boostFactor - 1.0) * SLINGSHOT_IMPULSE_MULTIPLIER
        console.log(`[SLINGSHOT] world=${worldId} speed=${speed.toFixed(1)} boost=${boostFactor.toFixed(2)}× impulse=+${impulse.toFixed(1)}`)
      }

      triggerSlingshotPulse()
      _slingshotActive = true
      _slingshotWorldPos = gravResult.nearestWorldPosition
      // TODO: Phase 2 — dispatch to mana system:
      // manaSystem.onSlingshotEvent(gravResult.slingshotEvent)
    } else {
      _slingshotActive = false
      // Keep worldPos alive briefly for fade-out (SlingshotArc handles its own fade)
    }

    // ── World entry: press F near a world, or at the portal, which is Origin's door (Phase 11) ──
    const atWorld = !!gravResult.nearestWorld && gravResult.nearestDistance < 3.0
    const atPortal = !atWorld && distanceToOrigin(pos) < PORTAL_DOOR_DISTANCE
    const canEnter = atWorld || atPortal
    sceneHints.canEnter = canEnter // touch: ENTER only shows when it would work
    sceneHints.enterLabel = 'ENTER'
    if (canEnter) sceneHints.enterText = `Enter ${atWorld && gravResult.nearestWorld ? gravResult.nearestWorld.name : ORIGIN_WORLD_ENTRY.name}`
    // Flown in, not spawned beside it. The portal doesn't count: everyone starts next to it.
    if (atWorld && !skillHold.current.canEnter && speedSqBefore > 1) progress.use('approach')
    skillHold.current.canEnter = atWorld
    if (events.justPressed.has('interact') && canEnter) {
      useUniverseStore.getState().enterWorld(gravResult.nearestWorld && atWorld ? gravResult.nearestWorld.id : ORIGIN_WORLD_ID)
    }
  })

  return null
}

/**
 * How near the portal (u) ENTER goes into Origin. Its ring has radius 3 and its halo 2.5,
 * so this is "at the portal" from any side, like the 3.0 a world uses for its own size.
 */
const PORTAL_DOOR_DISTANCE = 5
/** How near (u) a tap or click on the portal goes in. Further out it says to fly closer. */
const PORTAL_TAP_DISTANCE = 40

function distanceToOrigin(p: { x: number; y: number; z: number }): number {
  return Math.hypot(p.x - ORIGIN_POSITION.x, p.y - ORIGIN_POSITION.y, p.z - ORIGIN_POSITION.z)
}

/**
 * A tap or click on the portal in space. It used to open the giving sheet; giving now happens
 * inside, at the Wellkeeper (Phase 11, Q8), and the portal is Origin's door.
 */
function enterOriginByTap(): void {
  if (distanceToOrigin(flightController.position) > PORTAL_TAP_DISTANCE) {
    useChatStore.getState().showNotice('Fly closer to the portal to go inside Origin.')
    return
  }
  useUniverseStore.getState().enterWorld(ORIGIN_WORLD_ID)
}

/**
 * World Escape Handler — listens for Escape key to exit worlds.
 * Separate component so it can run even when flight is disabled.
 */
function WorldEscapeHandler() {
  const activeWorldId = useUniverseStore((s) => s.activeWorldId)

  useFrame(() => {
    if (!activeWorldId) return
    const events = inputManager.getEvents()
    if (events.justPressed.has('escape')) {
      useUniverseStore.getState().exitWorld()
    }
  })

  return null
}

/**
 * Universe view — the star map with worlds, players, and the portal.
 * Hidden when the player is inside a world.
 */
function UniverseView({ playerColor }: { playerColor: string }) {
  return (
    <>
      {/* Environment — the cosmos (starfield, clouds, nebula) */}
      <Environment />

      {/* Synced worlds from Universe CRDT (with LOD) */}
      <UniverseWorlds />

      {/* Gravity field lines — faint curved lines near worlds */}
      <GravityFieldLines />

      {/* Slingshot arc — reads shared state directly in useFrame */}
      <SlingshotArc />

      {/* Other players as glowing orbs */}
      <PlayerStars />

      {/* Local player orb (the camera follows this) */}
      <PlayerOrb color={playerColor} />

      {/* The flash and burst when a card or link lands you somewhere */}
      <ArrivalEffect />

      {/* The Aweborn Portal: Origin's door (the giving sheet moved inside, to the Wellkeeper) */}
      <DonationPortal onActivate={enterOriginByTap} />

      {/* Portal Beacon — faint golden light beam for wayfinding */}
      <PortalBeacon />

      {/* Living Frontier edge + the golden wave on new gifts (Phase 05) */}
      <SolidificationWave />

      {/* Every mana leaving the pool leaves as a shooting star (Phase 05 / M4) */}
      <ShootingStars />
    </>
  )
}

/**
 * Interior system (Phase 07): steps the shared interior movement sim,
 * draws the local player, and runs a third-person follow camera.
 */
/** 1 close · 2 medium · 3 far · 4 cinematic (same keys as flight) */
/** Where a carried object sits: in front of the player, at the height it was picked up from. */
function carryPosition(
  s: { x: number; y: number; z: number; fx: number; fz: number },
  h: { id: string; dist: number; lift: number; block?: boolean },
  o: { scaleY: number; scaleX?: number; scaleZ?: number },
): { x: number; y: number; z: number } {
  const p = { x: s.x + s.fx * h.dist, y: Math.max(s.y + h.lift, Math.abs(o.scaleY || 1) / 2), z: s.z + s.fz * h.dist }
  // Snap on (the builder's switch): it stays on the grid in your hands, so you see where it will rest
  if (!useSnapStore.getState().snap) return p
  return h.block ? snapCarriedBlock(p, h.id) : snapSpot(p, o.scaleX ?? 1, o.scaleZ ?? 1)
}

/** The turn a carried thing is set down with: on the grid's steps with Snap on, as held with it off. */
function restTurn(h: { rotY: number; block?: boolean }): number {
  if (!useSnapStore.getState().snap) return h.rotY
  return h.block ? snapQuarterTurn(h.rotY) : snapTurnStep(h.rotY)
}

function scaleOf(h: { k: number; base: { x: number; y: number; z: number } }) {
  return { x: h.base.x * h.k, y: h.base.y * h.k, z: h.base.z * h.k }
}

const CAM_DISTANCES = { 1: 3, 2: 4.5, 3: 9, 4: 20 } as const
const CAM_KEYS: Record<string, keyof typeof CAM_DISTANCES> = { cameraClose: 1, cameraMedium: 2, cameraFar: 3, cameraCinematic: 4 }
const NO_BOXES: Box[] = []
const EYE_HEIGHT = 1.5
/** The Mana Well's stone, as the box the body collides with. */
const ORIGIN_WELL_BOX: Box = {
  minX: ORIGIN_FIXTURES.well.x - WELL_RADIUS * 0.8,
  maxX: ORIGIN_FIXTURES.well.x + WELL_RADIUS * 0.8,
  minZ: ORIGIN_FIXTURES.well.z - WELL_RADIUS * 0.8,
  maxZ: ORIGIN_FIXTURES.well.z + WELL_RADIUS * 0.8,
  minY: -1,
  maxY: WELL_RIM_HEIGHT,
}

function InteriorSystem({ playerColor }: { playerColor: string }) {
  const { camera } = useThree()
  const { updatePosition, playerId } = usePresence()
  const activeWorldId = useUniverseStore((s) => s.activeWorldId)
  const avatar = useRef<THREE.Group>(null!)
  const objects = useWorldStore((s) => s.objects)
  const ghostVisible = usePlannerStore((s) => s.visible && s.worldId === activeWorldId)
  const ghostTerrain = usePlannerStore((s) => s.blueprint?.terrain)
  const voxelTerrain = useWorldStore((s) => s.voxelTerrain)
  // Terrain collides one chunk neighborhood at a time, following the player
  const refTerrain = voxelTerrain ?? ghostTerrain
  const [pcx, pcz] = usePlayerChunk(refTerrain)
  const halfExtent = refTerrain ? halfExtentOf(refTerrain) : undefined
  const shapes = useModelShapes((s) => s.shapes)
  // Grab (G): carry the object in front of you; Z / X turn it; G again sets it down
  const [heldId, setHeldId] = useState<string | null>(null)
  const held = useRef<{ id: string; block?: boolean; rotY: number; dist: number; lift: number; lastWrite: number; k: number; base: { x: number; y: number; z: number }; wrote?: { x: number; z: number }; offSince?: number } | null>(null)
  const turnKeys = useRef({ z: false, x: false, r: false, f: false })
  // Dig/fill edits (M5d) change the chunks' colliders
  const editsRev = useTerrainEditsRev((s) => s.rev)
  // The game's lobby: the draft while its creator is marking it (so they can stand in it before saving), else the saved one
  const lobbyBox = useLobbyBox(activeWorldId)
  const inMatch = useMatchStore((s) => s.playing !== null)
  const boxes = useMemo(() => {
    const near = (t: NonNullable<typeof refTerrain>) => chunksAround(t, pcx, pcz, COLLIDE_RADIUS).flatMap((c) => c.colliders)
    const real = voxelTerrain ? near(voxelTerrain) : NO_BOXES
    const ghost = ghostVisible && ghostTerrain && !sameTerrainShape(voxelTerrain, ghostTerrain) ? near(ghostTerrain) : NO_BOXES
    const solid = Array.from(objects.values()).filter((o) => !o.kick && o.id !== heldId)
    const out: Box[] = []
    for (const o of solid) {
      // Generated models collide with their actual shape; until it loads, they don't block
      // A roaming creature isn't at its home spot, so it doesn't block there (Life & minds)
      if (o.type === 'model') {
        const life = cleanLife(o.life)
        if (life && life.mode !== 'still' && life.roam > 0) continue
        out.push(...(modelColliders(o, shapes) ?? []))
      }
      else out.push(...collidersFor([o]))
    }
    // The lobby's floor holds people up (a lobby may float above the arena). Not during a match:
    // the players are on the stage, and a floor just over its ceiling is not theirs to bump.
    // `step`: a lobby marked a little above the ground is walked into, not jumped into.
    if (lobbyBox && !inMatch) out.push({ ...lobbyFloor(lobbyBox), step: true })
    // Origin's Mana Well is stone: walked around, or jumped onto, not through (Phase 11)
    if (activeWorldId === ORIGIN_WORLD_ID) {
      const { x: wx, z: wz } = ORIGIN_FIXTURES.well
      const ground = voxelTerrain ? placeOnTerrain(voxelTerrain, [wx + voxelTerrain.size[0] / 2, 0, wz + voxelTerrain.size[2] / 2]).y : 0
      out.push({ ...ORIGIN_WELL_BOX, minY: ground - 1, maxY: ground + WELL_RIM_HEIGHT })
    }
    return [...out, ...real, ...ghost]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- editsRev: chunksAround reads the edit overlay
  }, [objects, ghostVisible, ghostTerrain, voxelTerrain, heldId, shapes, pcx, pcz, editsRev, lobbyBox, inMatch, activeWorldId])

  /** Stop carrying (set down, deleted, or the server refused our moves). */
  const endCarry = () => {
    held.current = null
    localCarry.id = null
    setHeldId(null)
    useHeldItemStore.getState().setCarryingId(null)
  }

  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
    }
    // Moving is open to everyone for now; deleting and recolouring are still the placer's and the owners'
    const mayEditHeld = () => {
      const ok = !!held.current && canEditHere(useWorldStore.getState().objects.get(held.current.id))
      if (!ok) useChatStore.getState().showNotice('You can move this, but only its maker or the world\'s builders can change or remove it.')
      return ok
    }
    const toggleCarry = () => {
      // Ghost flight (Phase 10): the buttons belong to the camera, the body does nothing
      if (ghostCam.active) return
      const doc = useUniverseStore.getState().activeWorldDoc
      const s = interiorController.state
      if (held.current) {
        // Set it down where it is now. A roamer's x/z is its home: put the home where its
        // roam lands it right here, so it walks on from your hands instead of jumping away.
        const o = useWorldStore.getState().objects.get(held.current.id)
        if (doc && o) {
          const p = carryPosition(s, held.current, { scaleX: scaleOf(held.current).x, scaleY: scaleOf(held.current).y, scaleZ: scaleOf(held.current).z })
          const r = roams(o) ? roamOffset({ ...o, carry: undefined }) : { dx: 0, dz: 0 }
          moveObject(doc, o.id, { x: p.x - r.dx, y: p.y, z: p.z - r.dz }, restTurn(held.current), scaleOf(held.current), null)
          progress.use('arrange')
        }
        endCarry()
        return
      }
      const all = Array.from(useWorldStore.getState().objects.values()).filter((o) => !o.kick)
      // Only what you may move: the server reverts the rest. While moving is open
      // (world-policy OPEN_MOVING) that is everything off the stage, for any saved player.
      // Aim at where things are now (a roaming creature isn't at its home spot).
      const target = carryTarget(s, all.filter((o) => canMoveHere(o)), aimAt)
      if (!target) {
        if (carryTarget(s, all, aimAt)) useChatStore.getState().showNotice('That belongs to someone else. You can still kick it.')
        return
      }
      const at = livePosition(target, true)
      const half = 0.5 * Math.max(Math.abs(target.scaleX || 1), Math.abs(target.scaleZ || 1))
      held.current = { id: target.id, block: target.type === 'block', rotY: target.rotY ?? 0, dist: half + 1.2, lift: at.y - s.y, lastWrite: 0, k: Math.min(1, 30 / Math.max(Math.abs(target.scaleX || 1), Math.abs(target.scaleY || 1), Math.abs(target.scaleZ || 1))), base: { x: target.scaleX || 1, y: target.scaleY || 1, z: target.scaleZ || 1 } }
      setHeldId(target.id)
      useHeldItemStore.getState().setCarryingId(target.id)
    }
    const doPlaceHeld = () => {
      if (ghostCam.active) return
      if (playerId) placeEquippedItem(playerId)
    }
    const onAdjust = (ev: Event) => {
      const kind = (ev as CustomEvent<HeldAdjustKind>).detail
      const doc = useUniverseStore.getState().activeWorldDoc
      if (held.current && doc) {
        const h = held.current
        if (kind === 'delete') {
          if (!mayEditHeld()) return
          useWorldStore.getState().removeObject(doc, h.id)
          endCarry()
          return
        }
        if (kind === 'duplicate') {
          const sc = scaleOf(h)
          const p = carryPosition(interiorController.state, h, { scaleX: sc.x, scaleY: sc.y, scaleZ: sc.z })
          duplicateObject(doc, h.id, p, h.rotY, sc, playerId ?? '')
          return
        }
        if (kind === 'rotLeft') h.rotY -= Math.PI / 8
        else if (kind === 'rotRight') h.rotY += Math.PI / 8
        else if (kind === 'grow' || kind === 'shrink') {
          const big = Math.max(h.base.x, h.base.y, h.base.z)
          const factor = kind === 'grow' ? 1.15 : 1 / 1.15
          h.k = Math.min(30 / big, Math.max(0.3 / big, h.k * factor))
          h.dist = 0.5 * Math.max(h.base.x, h.base.z) * h.k + 1.2
        }
        const sc = scaleOf(h)
        moveObject(doc, h.id, carryPosition(interiorController.state, h, { scaleX: sc.x, scaleY: sc.y, scaleZ: sc.z }), h.rotY, sc)
        return
      }
      const store = useHeldItemStore.getState()
      if (kind === 'rotLeft') store.rotateItem(-Math.PI / 8)
      else if (kind === 'rotRight') store.rotateItem(Math.PI / 8)
      else if (kind === 'grow') store.scaleItem(1.15)
      else if (kind === 'shrink') store.scaleItem(1 / 1.15)
    }
    const onRecolor = (ev: Event) => {
      const color = (ev as CustomEvent<string>).detail
      const doc = useUniverseStore.getState().activeWorldDoc
      if (held.current && doc) {
        if (mayEditHeld()) recolorObject(doc, held.current.id, color)
        return
      }
      useHeldItemStore.getState().colorItem(color)
    }
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return
      if (held.current && (e.code === 'Backspace' || e.code === 'Delete') && !e.repeat) {
        e.preventDefault()
        const doc = useUniverseStore.getState().activeWorldDoc
        if (!mayEditHeld()) return
        if (doc) useWorldStore.getState().removeObject(doc, held.current.id)
        endCarry()
        return
      }
      if (matchesBinding(e, 'heldRotateLeft')) turnKeys.current.z = true
      if (matchesBinding(e, 'heldRotateRight')) turnKeys.current.x = true
      if (matchesBinding(e, 'heldGrow')) turnKeys.current.r = true
      if (matchesBinding(e, 'heldShrink')) turnKeys.current.f = true
      if (matchesBinding(e, 'placeHeld') && !e.repeat) {
        e.preventDefault()
        doPlaceHeld()
        return
      }
      if (matchesBinding(e, 'snapToggle') && !e.repeat) {
        useSnapStore.getState().toggle()
        return
      }
      if (!matchesBinding(e, 'carry') || e.repeat) return
      toggleCarry()
    }
    const up = (e: KeyboardEvent) => {
      if (matchesBinding(e, 'heldRotateLeft')) turnKeys.current.z = false
      if (matchesBinding(e, 'heldRotateRight')) turnKeys.current.x = false
      if (matchesBinding(e, 'heldGrow')) turnKeys.current.r = false
      if (matchesBinding(e, 'heldShrink')) turnKeys.current.f = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener(CARRY_TOGGLE_EVENT, toggleCarry)
    window.addEventListener(PLACE_HELD_EVENT, doPlaceHeld)
    window.addEventListener(HELD_ADJUST_EVENT, onAdjust)
    window.addEventListener(HELD_RECOLOR_EVENT, onRecolor)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener(CARRY_TOGGLE_EVENT, toggleCarry)
      window.removeEventListener(PLACE_HELD_EVENT, doPlaceHeld)
      window.removeEventListener(HELD_ADJUST_EVENT, onAdjust)
      window.removeEventListener(HELD_RECOLOR_EVENT, onRecolor)
      useHeldItemStore.getState().setCarryingId(null)
      localCarry.id = null
    }
  }, [playerId])
  const camTarget = useRef(new THREE.Vector3())
  const camPos = useRef(new THREE.Vector3())
  const camDist = useRef<number>(CAM_DISTANCES[2])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      const id = Object.keys(CAM_KEYS).find((a) => matchesBinding(e, a))
      const k = id ? CAM_KEYS[id] : undefined
      if (k) interiorController.camDistGoal = CAM_DISTANCES[k]
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Every world entered is an arrival, also from one world straight into another (a portal
  // to a child world, or back out to the parent): this component stays mounted across
  // those, so the reset is keyed on the world. Without it nobody arrived in a child
  // world's lobby, and the "emerge in front of the portal" spot was never used.
  useEffect(() => {
    interiorController.reset()
    // Flight rolls camera.up with the ship; interiors are always upright
    camera.up.set(0, 1, 0)
    const s = interiorController.state
    camTarget.current.set(s.x, s.y + EYE_HEIGHT, s.z)
    camPos.current.set(s.x - s.fx * camDist.current, s.y + EYE_HEIGHT + 1, s.z - s.fz * camDist.current)
    camera.position.copy(camPos.current)
    camera.lookAt(camTarget.current)
  }, [camera, activeWorldId])

  // A world with a game: new arrivals land in its lobby, facing the arena (Phase 10, Q5).
  // Returning to a saved spot is not an arrival. The game can reach a cached world a moment
  // after it loads, so the arrival stays open for a few seconds, then it's spent.
  const worldLoaded = useWorldStore((s) => s.loaded)
  const lobbyArrival = useWorldStore((s) => s.meta?.game?.lobby?.arrival.join(',') ?? '')
  useEffect(() => {
    if (!worldLoaded || !interiorController.freshArrival) return
    const g = useWorldStore.getState().meta?.game
    if (!g?.lobby) {
      const t = setTimeout(() => { interiorController.freshArrival = false }, 4000)
      return () => clearTimeout(t)
    }
    interiorController.freshArrival = false
    const [ax, ay, az] = g.lobby.arrival
    interiorController.arriveAt({ x: ax, y: ay, z: az }, g.arena ? { x: g.arena.at[0], z: g.arena.at[2] } : undefined)
    const s = interiorController.state
    camTarget.current.set(s.x, s.y + EYE_HEIGHT, s.z)
    camPos.current.set(s.x - s.fx * camDist.current, s.y + EYE_HEIGHT + 1, s.z - s.fz * camDist.current)
    camera.position.copy(camPos.current)
    camera.lookAt(camTarget.current)
  }, [worldLoaded, lobbyArrival, camera, activeWorldId])

  // New or reshaped terrain under the player: stand on top of it, not inside it
  useEffect(() => {
    if (!refTerrain) return
    const s = interiorController.state
    const surface = placeOnTerrain(refTerrain, [s.x + refTerrain.size[0] / 2, 0, s.z + refTerrain.size[2] / 2]).y
    interiorController.liftTo(surface)
  }, [refTerrain])

  useFrame((_state, delta) => {
    const physics = useWorldStore.getState().physics
    // Hold still until the world has loaded: its terrain isn't there to stand on yet
    // Ghost camera (Phase 10): the sticks fly the camera, so the body gets no time to move in
    const t = useWorldStore.getState().loaded ? interiorController.update(ghostCam.active ? 0 : delta, physics, boxes, halfExtent) : 1
    const p = interiorController.prev
    const s = interiorController.state
    const x = p.x + (s.x - p.x) * t
    const y = p.y + (s.y - p.y) * t
    const z = p.z + (s.z - p.z) * t

    if (avatar.current) {
      avatar.current.position.set(x, y, z)
      avatar.current.rotation.y = Math.atan2(-s.fx, -s.fz)
    }

    // Camera behind the player, raised by the look pitch
    camDist.current += (interiorController.camDistGoal - camDist.current) * (1 - Math.exp(-4 * delta)) // smooth zoom
    const D = camDist.current
    const cp = Math.cos(s.pitch)
    const sp = Math.sin(s.pitch)
    const target = camTarget.current.set(x, y + EYE_HEIGHT, z)
    const desired = new THREE.Vector3(
      x - s.fx * cp * D,
      y + EYE_HEIGHT - sp * D + 0.6 + D * 0.12,
      z - s.fz * cp * D,
    )
    desired.y = Math.max(0.3, desired.y) // never dip under the ground
    // Something solid between the eye and the camera (the floor when looking up, a wall
    // behind): stop just short of it, with the boxes the body collides with
    const clip = (v: THREE.Vector3) => {
      const f = cameraClipFraction(target.x, target.y, target.z, v.x, v.y, v.z, boxes)
      if (f < 1) v.lerpVectors(target, v, f)
    }
    clip(desired)
    // A teleport (a match placing the player, Phase 10): jump there, don't glide across the world
    if (interiorController.camSnap) {
      interiorController.camSnap = false
      camPos.current.copy(desired)
    } else {
      camPos.current.lerp(desired, 1 - Math.exp(-12 * delta))
      clip(camPos.current) // the glide itself must not pass through anything either
    }
    camera.position.copy(camPos.current)
    camera.up.set(0, 1, 0)
    camera.lookAt(target)
    // Where the player looks, for placing a block against what they look at (heldItemStore → aimedBlockCell)
    const ax = target.x - camera.position.x, ay = target.y - camera.position.y, az = target.z - camera.position.z
    viewAim.on = !ghostCam.active && Math.hypot(ax, ay, az) > 1e-3
    viewAim.ex = target.x; viewAim.ey = target.y; viewAim.ez = target.z
    viewAim.dx = ax; viewAim.dy = ay; viewAim.dz = az
    if (ghostCam.active) ghostCam.apply(camera, delta) // watching a match from inside: the camera leaves the body where it stands

    // Presence: interior coordinates + facing, tagged with the world
    updatePosition({ x, y, z }, { x: s.vx, y: s.vy, z: s.vz }, activeWorldId, { x: s.fx, z: s.fz })

    // Kick (C): the object in front of you; 2 CRDT writes per kick
    const doc = useUniverseStore.getState().activeWorldDoc
    const nonKicked = Array.from(objects.values()).filter((o) => !o.kick && o.id !== held.current?.id)
    const targetObj = kickTarget(s, nonKicked, aimAt)
    const heldStore = useHeldItemStore.getState()
    sceneHints.hasTargetObject = targetObj !== null
    sceneHints.isCarryingObject = held.current !== null
    sceneHints.hasHeldItem = heldStore.item !== null
    sceneHints.placeLabel = heldStore.item?.kind === 'terrain' ? (heldStore.item.op === 'dig' ? 'DIG' : 'FILL') : 'PLACE'

    // If not carrying an existing world object, Z/X/=/− rotate/scale the equipped item in hand
    if (!held.current && heldStore.item && heldStore.item.kind !== 'block' && heldStore.item.kind !== 'terrain') {
      const rotDelta = ((turnKeys.current.x ? 1 : 0) - (turnKeys.current.z ? 1 : 0)) * 1.8 * delta
      if (rotDelta !== 0) heldStore.rotateItem(rotDelta)
      const scaleExp = ((turnKeys.current.r ? 1 : 0) - (turnKeys.current.f ? 1 : 0)) * 1.0 * delta
      if (scaleExp !== 0) heldStore.scaleItem(Math.exp(scaleExp))
    }

    // Carrying: the object follows in front of you. You see it every frame (localCarry, drawn from
    // your own hands at the interpolated pose); everyone else sees ≤ 10 writes/s, smoothed on their side.
    if (doc && held.current) {
      const h = held.current
      const o = objects.get(h.id)
      if (!o) {
        endCarry()
      } else {
        h.rotY += ((turnKeys.current.x ? 1 : 0) - (turnKeys.current.z ? 1 : 0)) * 1.8 * delta
        const big = Math.max(h.base.x, h.base.y, h.base.z)
        h.k = Math.min(30 / big, Math.max(0.3 / big, h.k * Math.exp(((turnKeys.current.r ? 1 : 0) - (turnKeys.current.f ? 1 : 0)) * 1.0 * delta)))
        h.dist = 0.5 * Math.max(h.base.x, h.base.z) * h.k + 1.2
        const sc = scaleOf(h)
        const pose = carryPosition({ x, y, z, fx: s.fx, fz: s.fz }, h, { scaleX: sc.x, scaleY: sc.y, scaleZ: sc.z })
        const now = performance.now()
        // The server refused our moves (it isn't ours after all): it keeps snapping back to where it
        // was. Let go instead of tugging it back and forth.
        const live = useWorldStore.getState().objects.get(h.id)
        const off = !!h.wrote && !!live && Math.hypot(live.x - h.wrote.x, live.z - h.wrote.z) > 2.5
        h.offSince = off ? h.offSince ?? now : undefined
        if (h.offSince !== undefined && now - h.offSince > 400) {
          endCarry()
          useChatStore.getState().showNotice('You can’t move that one. You can still kick it.')
        } else {
          Object.assign(localCarry, { id: h.id, x: pose.x, y: pose.y, z: pose.z, rotY: h.rotY, sx: sc.x, sy: sc.y, sz: sc.z })
          if (now - h.lastWrite > 100) {
            h.lastWrite = now
            h.wrote = { x: pose.x, z: pose.z }
            moveObject(doc, h.id, pose, h.rotY, sc, playerId ?? 'guest')
          }
        }
      }
    }
    // Check if player is standing next to a nested child world portal or the Return Portal inside this world
    let nearestChildWorldId: string | null = null
    let nearestChildDist = 3.2
    let nearReturnPortal = false
    if (activeWorldId) {
      const uState = useUniverseStore.getState()
      for (const w of uState.worlds.values()) {
        if (w.parentWorldId !== activeWorldId) continue
        const d = Math.hypot(w.resolvedPosition.x - x, w.resolvedPosition.z - z)
        if (d < nearestChildDist) {
          nearestChildDist = d
          nearestChildWorldId = w.id
        }
      }
      const hasParent = Boolean(
        uState.worlds.get(activeWorldId)?.parentWorldId ?? useWorldStore.getState().meta?.parentWorldId,
      )
      if (hasParent) {
        const returnDist = Math.hypot(RETURN_PORTAL_XZ.x - x, RETURN_PORTAL_XZ.z - z)
        if (returnDist < nearestChildDist) {
          nearReturnPortal = true
          nearestChildWorldId = null
        }
      }
    }
    // Origin's own places (Phase 11): the Wellkeeper, the card portal, the door out. A card
    // portal with no card tapped yet has nothing to enter, so the button stays KICK there.
    // (It is no longer sealed for a first-timer: a card opens its world on the first tap, 2026-12-31.)
    const fixture = activeWorldId === ORIGIN_WORLD_ID ? originFixtureAt(x, z) : null
    const lastCard = fixture?.id === 'cardPortal' ? useLastCard.getState().card : null
    const useFixture = fixture !== null && (fixture.id !== 'cardPortal' || lastCard !== null)
    // Firstlight's teachers (slice 4): none stands within reach of a fixture, so one or the other
    const teacher = activeWorldId === ORIGIN_WORLD_ID && !useFixture ? teacherAt(x, z) : null
    sceneHints.canEnter = nearestChildWorldId !== null || nearReturnPortal || useFixture || teacher !== null
    sceneHints.enterLabel = teacher ? 'TALK' : !useFixture ? 'ENTER' : fixture?.id === 'wellkeeper' ? 'TALK' : fixture?.id === 'door' ? 'LEAVE' : 'ENTER'
    sceneHints.talkTo = teacher ? teacher.name.replace(/^The/, 'the') : 'the Wellkeeper'
    if (sceneHints.canEnter) {
      // The desktop prompt, in the order the key is answered below
      const world = (id: string | null | undefined) => (id ? useUniverseStore.getState().worlds.get(id)?.name ?? (id === ORIGIN_WORLD_ID ? ORIGIN_WORLD_ENTRY.name : null) : null)
      sceneHints.enterText = sceneHints.enterLabel === 'TALK' ? `Talk to ${sceneHints.talkTo}`
        : sceneHints.enterLabel === 'LEAVE' ? 'Leave for space'
        : useFixture ? `Enter ${lastCard?.name ?? 'the card portal'}`
        : nearReturnPortal ? `Return to ${world(useUniverseStore.getState().worlds.get(activeWorldId ?? '')?.parentWorldId ?? useWorldStore.getState().meta?.parentWorldId) ?? 'the world outside'}`
        : `Enter ${world(nearestChildWorldId) ?? 'this world'}`
    }
    useOriginStore.getState().setNear(fixture && useFixture ? fixture.id : null)
    useOriginStore.getState().setNearTeacher(teacher ? teacher.id : null)

    if (doc) {
      // Not while ghost flying: the body neither kicks nor walks through a portal
      if (inputManager.getEvents().justPressed.has('interact') && !ghostCam.active) {
        if (teacher) {
          useOriginStore.getState().setTalkingTo(teacher.id)
          return
        }
        if (fixture && useFixture) {
          if (fixture.id === 'wellkeeper') useOriginStore.getState().setTalking(true)
          else if (fixture.id === 'door') useUniverseStore.getState().exitWorld(true)
          else if (lastCard) void teleportSystem.teleportToId(lastCard.id)
          return
        }
        if (nearReturnPortal) {
          useUniverseStore.getState().exitWorld()
          return
        }
        if (nearestChildWorldId) {
          useUniverseStore.getState().enterWorld(nearestChildWorldId)
          return
        }
        // Kick what you see where you see it (a roaming creature flies from where it walks).
        // Not in a closed world (Origin): the server would only put it back.
        if (targetObj && !closedToMe()) kickObject(doc, targetObj.id, kickVelocity(s.fx, s.fz), playerId ?? undefined, roams(targetObj) ? livePosition(targetObj, true) : undefined)
      }
      // Land kicks: the kicker writes the landing (every client computes the same flight); anyone
      // else only if the kicker left before doing it. A roamer's home moves so its roam starts
      // where it landed.
      const now = serverNow()
      for (const o of objects.values()) {
        const k = o.kick
        if (!k) continue
        const age = now - k.t
        const mineToLand = !k.by || k.by === playerId
        if (age > (mineToLand ? KICK_SETTLE_SEC : KICK_ORPHAN_SEC) * 1000) {
          const land = trajectoryAt(kickPath(o), KICK_SETTLE_SEC)
          const r = roams(o) ? roamOffset({ ...o, kick: undefined }, now) : { dx: 0, dz: 0 }
          settleObject(doc, o.id, { x: land.x - r.dx, y: land.y, z: land.z - r.dz })
        }
      }
    }
  })

  return (
    <>
      <group ref={avatar}>
        <CapsuleAvatar color={playerColor} />
        {playerId && <ChatBubble playerId={playerId} />}
      </group>
      {activeWorldId && <InteriorPlayers worldId={activeWorldId} />}
    </>
  )
}

/** Simple avatar: a glowing capsule with a nose that shows facing (-Z). */
function CapsuleAvatar({ color }: { color: string }) {
  return (
    <>
      <mesh position={[0, 0.85, 0]}>
        <capsuleGeometry args={[0.3, 1.1, 6, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} />
      </mesh>
      <mesh position={[0, 1.35, -0.3]}>
        <sphereGeometry args={[0.08, 12, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </>
  )
}

/** Other players inside the same world, smoothed toward their latest presence. */
function InteriorPlayers({ worldId }: { worldId: string }) {
  const { players } = usePresence()
  const refs = useRef(new Map<string, THREE.Group>())

  useFrame((_state, delta) => {
    const live = getPresenceState()
    const k = 1 - Math.exp(-15 * delta)
    for (const [id, g] of refs.current) {
      const p = live.get(id)
      const here = !!p && p.inWorld === worldId
      // Firstlight (Phase 11, Q4): a learner in the lane is alone; the village fades in on the way to the gate
      const shown = here && worldId === ORIGIN_WORLD_ID ? companyShown(interiorController.state, p.position) : 1
      if (!here || shown < 0.15) {
        g.visible = false
        continue
      }
      g.scale.setScalar(shown)
      if (!g.visible) g.position.set(p.position.x, p.position.y, p.position.z) // just arrived: snap
      g.visible = true
      g.position.x += (p.position.x - g.position.x) * k
      g.position.y += (p.position.y - g.position.y) * k
      g.position.z += (p.position.z - g.position.z) * k
      if (p.facing) g.rotation.y = Math.atan2(-p.facing.x, -p.facing.z)
    }
  })

  return (
    <>
      {Array.from(players.values()).map((p) => (
        <group
          key={p.id}
          visible={false}
          ref={(g) => {
            if (g) refs.current.set(p.id, g)
            else refs.current.delete(p.id)
          }}
        >
          <CapsuleAvatar color={p.color} />
          <NameTag playerId={p.id} />
          <ChatBubble playerId={p.id} />
        </group>
      ))}
    </>
  )
}

/**
 * Applies the display-quality tier to things the Canvas only reads at
 * creation (camera far plane), and runs the Auto frame-rate monitor.
 */
function QualityController() {
  const { camera } = useThree()
  const tier = useQualityTier()
  const isAuto = useQualityStore((s) => s.setting === 'auto')

  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.far = tier.cameraFar
      camera.updateProjectionMatrix()
    }
  }, [camera, tier.cameraFar])

  if (!isAuto) return null
  return (
    <PerformanceMonitor
      onIncline={() => useQualityStore.getState().autoIncline()}
      onDecline={() => useQualityStore.getState().autoDecline()}
    />
  )
}

function SceneContent() {
  const activeWorldId = useUniverseStore((s) => s.activeWorldId)
  const isInWorld = activeWorldId !== null
  const tier = useQualityTier()
  const atmosphere = useAtmosphere()

  // Get player color from presence (stored in sessionStorage)
  const { playerColor } = usePresence()

  return (
    <>
      <QualityController />

      {/* Flight system — drives player movement + camera */}
      <FlightSystem />

      {/* World escape handler */}
      <WorldEscapeHandler />
      {/* The music: always on, every world sings, ears on your character (2026-11-03) */}
      <MusicDriver />

      {/* Interior movement + camera (only when in a world) */}
      {isInWorld && <InteriorSystem playerColor={playerColor} />}

      {/* Fog — different for universe vs world interior */}
      {/* Universe fog follows the quality tier (view distance) */}
      <fog attach="fog" args={[
        isInWorld ? (atmosphere?.sky.horizon ?? '#050510') : '#050510',
        isInWorld ? (atmosphere?.fogNear ?? 15) : tier.fogNear,
        isInWorld ? (atmosphere?.fogFar ?? 50) : tier.fogFar,
      ]} />

      {/* Universe view — star map (hidden when inside a world) */}
      {!isInWorld && <UniverseView playerColor={playerColor} />}

      {/* World interior — inside a world (shown when entered) */}
      {isInWorld && (
        <Quiet what="the inside of the world">
          <Suspense fallback={null}>
            <WorldInterior />
            {/* The story stone: how this world was made, readable by every visitor */}
            <MakingOfStone />
          </Suspense>
        </Quiet>
      )}

      {/* Post-processing (off on Low) */}
      {tier.bloom && (
        <Quiet what="bloom">
          <Suspense fallback={null}>
            <SceneEffects isInWorld={isInWorld} />
          </Suspense>
        </Quiet>
      )}

      <Preload all />
    </>
  )
}

export function Scene({ onProgress }: SceneProps) {
  const [, setReady] = useState(false)
  const tier = useQualityTier()
  const composing = usePhotoStore((s) => s.composing)
  // No graphics chip: a quarter of the pixels, whatever the tier (lib/gpu.ts)
  const baseDpr = gpu.software ? SOFTWARE_DPR : Math.min(tier.dpr, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
  // Photo mode (M6b): render sharp enough that the card frame holds ~1100 px (capped at 3×)
  const dpr = composing && typeof window !== 'undefined'
    ? Math.min(3, Math.max(baseDpr, CARD_PHOTO.width / Math.max(1, Math.min(window.innerWidth - 24, ((window.innerHeight - 200) * 11) / 9))))
    : baseDpr

  const handleCreated = useCallback(() => {
    // Done as soon as the scene has really drawn (2026-10-22, Alex: "make it
    // faster"). This used to fill a fake bar on a random 200 ms timer (~1.6 s of
    // pure waiting). Two animation frames = the first frame was rendered and shown.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setReady(true)
        onProgress(100)
      }),
    )
  }, [onProgress])

  return (
    <div className="canvas-container">
      <Canvas
        camera={{ position: [0, 2, 60], fov: 60, near: 0.1, far: 500 }}
        dpr={dpr}
        gl={{
          antialias: !gpu.software, // smoothing edges costs a processor several times the drawing
          preserveDrawingBuffer: true,
          toneMapping: 3, // ACESFilmicToneMapping
          toneMappingExposure: 1.0,
        }}
        onCreated={handleCreated}
      >
        <Suspense fallback={null}>
          <SceneContent />
        </Suspense>
      </Canvas>
    </div>
  )
}
