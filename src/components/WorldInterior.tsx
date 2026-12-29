import { GhostPreview, WorldTerrain } from './GhostPreview'
import { GameOutlines } from './GameOutlines'
import { MatchWorld } from './match/MatchWorld'
import { WatchWorld } from './match/WatchWorld'
import { useRef, useMemo, useState, useEffect, Component, type ReactNode } from 'react'
import { serverNow } from '../lib/serverClock'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useWorldStore } from '../stores/worldStore'
import { useUniverseStore } from '../stores/universeStore'
import type { PlacedObject } from '@aweborn/shared/crdt-schema'
import { trajectoryAt } from '@aweborn/shared/sim/interior'
import { kickPath, localCarry } from '../stores/livePosition'
import { Suspense } from 'react'
import { Html, useGLTF } from '@react-three/drei'
import { AUTH_URL } from '../lib/player'
import { markModelFailed, prepareModelAsset, useModelShapes } from '../stores/modelShapes'
import { placeOnTerrain } from '../stores/worldVoxels'
import { useAtmosphere } from '../hooks/useAtmosphere'
import { useQualityTier } from '../stores/qualityStore'
import type { BlueprintSky } from '@aweborn/shared/blueprint'
import { ORIGIN_WORLD_ID, RETURN_PORTAL_XZ, type WorldEntry } from '@aweborn/shared/crdt-schema'
import { OriginInterior } from './OriginInterior'
import { useHeldItemStore, computePlacementTarget, computeTerrainTarget } from '../stores/heldItemStore'
import { interiorController } from '../systems/InteriorController'
import { useKeyLabel } from '../stores/keybindingStore'
import { PictureObject, SoundObject, SignObject, ORB_GEO, RING_GEO } from './MediaObjects'
import { SOUND_COLORS } from '../lib/soundKinds'
import { LivingModel } from './LivingModel'
import { cleanLife } from '@aweborn/shared/life'

/** A generated model that breathes, roams or is animated (Phase 07 Life & minds), or has a mind. */
const isLiving = (o: PlacedObject): boolean => {
  if (o.type !== 'model' || !o.asset || o.kick) return false
  const l = cleanLife(o.life)
  return (!!l && l.mode !== 'still') || !!o.mind
}

/** A model that fails to load must not take the whole scene down: show a wireframe stand-in instead. */
class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode; asset?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(err: unknown) {
    console.warn('[model] failed to load, showing a placeholder:', err)
    markModelFailed(this.props.asset)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/**
 * Loads the GLTF from S3/API and hands it to `prepareModelAsset` (which registers
 * the 8×8 collider + proxy synchronously, then decimates the mesh & bakes a
 * single-texture Lambert material off-thread/per-frame). Never mounts the raw
 * 120k-triangle PBR scene into WebGL.
 */
function GeneratedModelLoader({ asset, maxTris }: { asset: string; maxTris: number }) {
  const { scene } = useGLTF(`${AUTH_URL}/assets/${asset}?v=2`)
  useEffect(() => {
    prepareModelAsset(asset, scene, maxTris)
  }, [asset, scene, maxTris])
  return null
}

/** Simplified generated model for previews (such as HeldItemPreview). */
function GeneratedModel({ asset }: { asset: string }) {
  const tier = useQualityTier()
  const parts = useModelShapes((s) => s.models[asset])
  const proxyGeo = useModelShapes((s) => s.proxies[asset])
  return (
    <group>
      {!parts && <GeneratedModelLoader asset={asset} maxTris={tier.modelMaxTris} />}
      {parts ? (
        parts.map((part, i) => <mesh key={i} geometry={part.lod1} material={part.material} />)
      ) : proxyGeo ? (
        <mesh geometry={proxyGeo}>
          <meshLambertMaterial vertexColors />
        </mesh>
      ) : (
        <mesh geometry={GEOMETRIES.cube}>
          <meshBasicMaterial color="#9fe8ff" wireframe transparent opacity={0.6} />
        </mesh>
      )}
    </group>
  )
}

/**
 * World Interior View — renders the inside of a world when the player
 * has entered one.
 *
 * Objects from the World CRDT are rendered as Three.js primitives.
 * The scene includes a ground plane with grid, ambient lighting
 * colored by the world's palette, and a sky dome.
 */

// ── Object Geometries ────────────────────────────────────────────────

const pyramid = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4) // base corners at radius 0.707 → a 1 x 1 square
pyramid.rotateY(Math.PI / 4)

const GEOMETRIES: Record<string, THREE.BufferGeometry> = {
  cube: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(0.5, 24, 24),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  cone: new THREE.ConeGeometry(0.5, 1, 24),
  pyramid,
  torus: new THREE.TorusGeometry(0.35, 0.15, 12, 32), // 1 m across, matching its unit collider
}

function getGeometry(type: string): THREE.BufferGeometry {
  return GEOMETRIES[type] ?? GEOMETRIES.cube
}

// ── Placed Object Mesh ───────────────────────────────────────────────

/** How long a collision-nudged object takes to glide to its new spot (M7c). */
const NUDGE_SLIDE_S = 0.9

function PlacedObjectMesh({ obj, worldColor, fogFar }: { obj: PlacedObject; worldColor: string; fogFar: number }) {
  const ref = useRef<THREE.Mesh>(null!)
  const groupRef = useRef<THREE.Group>(null!)
  const partMeshRefs = useRef<(THREE.Mesh | null)[]>([])
  const activeLodRef = useRef<0 | 1 | 2>(0)
  /** Collision nudge slide (M7c): which nudge we're playing and when it started here. */
  const slideRef = useRef<{ t: number; at: number } | null>(null)
  /** Where it's drawn: glides to each new x/y/z (someone carrying it writes 10 times a second). */
  const shown = useRef<{ x: number; y: number; z: number; rotY: number } | null>(null)
  const [shouldLoad, setShouldLoad] = useState(false)
  const tier = useQualityTier()
  const preparedParts = useModelShapes((s) => (obj.asset ? s.models[obj.asset] : undefined))
  const proxyGeo = useModelShapes((s) => (obj.asset ? s.proxies[obj.asset] : undefined))
  const geo = useMemo(() => getGeometry(obj.type), [obj.type])

  // Library items (blocks, shapes) keep the exact color they were placed with and stand still
  const placedLook = !!obj.color
  const objRadius = Math.max(Math.abs(obj.scaleX || 1), Math.abs(obj.scaleY || 1), Math.abs(obj.scaleZ || 1)) * 0.75

  // Material color: derive from world color + object type (legacy objects)
  const color = useMemo(() => {
    if (obj.color) return new THREE.Color(obj.color)
    const base = new THREE.Color(worldColor)
    // Vary hue slightly by object type for visual diversity
    const hsl = { h: 0, s: 0, l: 0 }
    base.getHSL(hsl)

    const typeOffset: Record<string, number> = {
      cube: 0, sphere: 0.08, cylinder: 0.16, cone: -0.08, torus: -0.16,
    }
    hsl.h = (hsl.h + (typeOffset[obj.type] ?? 0) + 1) % 1
    hsl.s = Math.min(hsl.s + 0.1, 1)
    hsl.l = Math.min(hsl.l + 0.15, 0.85)
    return new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l)
  }, [worldColor, obj.type, obj.color])

  // Subtle float animation; a kicked object follows the shared flight sim;
  // distant objects cull past the fog and models step smoothly across 3 decimated LODs.
  useFrame((state, delta) => {
    const target = (ref.current ?? groupRef.current) as THREE.Object3D | null
    if (!target) return

    let px = obj.x
    let py = obj.y
    let pz = obj.z
    let rotY = obj.rotY
    const mine = localCarry.id === obj.id
    if (mine) {
      // In your hands: exactly where you hold it, every frame
      px = localCarry.x
      py = localCarry.y
      pz = localCarry.z
      rotY = localCarry.rotY
    } else if (obj.kick) {
      // The shared flight (computed once per kick), smooth between its 60 Hz steps
      const p = trajectoryAt(kickPath(obj), (serverNow() - obj.kick.t) / 1000)
      px = p.x
      py = p.y
      pz = p.z
    } else if (obj.nudge) {
      const n = obj.nudge
      // Only a fresh nudge (server clock, so allow some skew) from close by plays; old ones are history
      if (slideRef.current?.t !== n.t) {
        const fresh = Math.abs(serverNow() - n.t) < 10_000 && Math.hypot(n.fx - obj.x, n.fz - obj.z) < 8
        slideRef.current = { t: n.t, at: fresh ? state.clock.elapsedTime : -1 }
      }
      const k = slideRef.current.at < 0 ? 1 : (state.clock.elapsedTime - slideRef.current.at) / NUDGE_SLIDE_S
      if (k < 1) {
        const e = 1 - (1 - k) ** 3
        px = n.fx + (obj.x - n.fx) * e
        pz = n.fz + (obj.z - n.fz) * e
      }
    }

    // Someone else moving it (a carry, a landing): glide there instead of stepping
    const sh = shown.current
    if (!sh || mine || obj.kick || Math.hypot(px - sh.x, py - sh.y, pz - sh.z) > 4) {
      shown.current = { x: px, y: py, z: pz, rotY }
    } else {
      const k = 1 - Math.exp(-16 * delta)
      sh.x += (px - sh.x) * k
      sh.y += (py - sh.y) * k
      sh.z += (pz - sh.z) * k
      sh.rotY += Math.atan2(Math.sin(rotY - sh.rotY), Math.cos(rotY - sh.rotY)) * k
      px = sh.x
      py = sh.y
      pz = sh.z
      rotY = sh.rotY
    }

    const dx = state.camera.position.x - px
    const dy = state.camera.position.y - py
    const dz = state.camera.position.z - pz
    const dist = Math.hypot(dx, dy, dz)
    const cullDist = fogFar + objRadius + 8

    if (obj.type === 'model' && !shouldLoad && !preparedParts && dist <= cullDist + 24) {
      setShouldLoad(true)
    }

    if (dist > cullDist) {
      target.visible = false
      return
    }
    target.visible = true

    if (preparedParts) {
      const nearDist = tier.modelDetailDist * 0.45 + objRadius
      const midDist = tier.modelDetailDist + objRadius * 1.5
      const desiredLod: 0 | 1 | 2 = dist <= nearDist ? 0 : dist <= midDist ? 1 : 2
      if (desiredLod !== activeLodRef.current) {
        activeLodRef.current = desiredLod
        for (let i = 0; i < preparedParts.length; i++) {
          const m = partMeshRefs.current[i]
          const p = preparedParts[i]
          if (m && p) m.geometry = desiredLod === 0 ? p.lod0 : desiredLod === 1 ? p.lod1 : p.lod2
        }
      }
    }

    if (mine) {
      target.scale.set(localCarry.sx, localCarry.sy, localCarry.sz)
    } else if (target.scale.x !== obj.scaleX || target.scale.y !== obj.scaleY || target.scale.z !== obj.scaleZ) {
      target.scale.set(obj.scaleX, obj.scaleY, obj.scaleZ)
    }
    if (obj.kick) {
      // Upright while it flies (the old tumble snapped back on landing)
      target.position.set(px, py, pz)
      target.rotation.set(obj.type === 'model' ? 0 : obj.rotX, rotY, obj.type === 'model' ? 0 : obj.rotZ)
    } else if (obj.type === 'model') {
      // Generated models stand still where they were placed
      target.position.set(px, py, pz)
      target.rotation.set(0, rotY, 0)
      return
    } else if (placedLook) {
      target.position.set(px, py, pz)
      target.rotation.set(obj.rotX, rotY, obj.rotZ)
      return
    } else {
      target.position.set(px, py + Math.sin(state.clock.elapsedTime * 0.5 + obj.x * 0.1) * 0.05, pz)
      target.rotation.y += 0.003
    }
  })

  if (obj.type === 'model' && obj.asset) {
    return (
      <group ref={groupRef as never} position={[obj.x, obj.y, obj.z]} scale={[obj.scaleX, obj.scaleY, obj.scaleZ]}>
        {!preparedParts && shouldLoad && (
          <ModelBoundary fallback={null} asset={obj.asset}>
            <Suspense fallback={null}>
              <GeneratedModelLoader asset={obj.asset} maxTris={tier.modelMaxTris} />
            </Suspense>
          </ModelBoundary>
        )}
        {preparedParts ? (
          preparedParts.map((part, i) => (
            <mesh
              key={i}
              ref={(el) => {
                partMeshRefs.current[i] = el
              }}
              geometry={activeLodRef.current === 0 ? part.lod0 : activeLodRef.current === 1 ? part.lod1 : part.lod2}
              material={part.material}
            />
          ))
        ) : proxyGeo ? (
          <mesh geometry={proxyGeo}>
            <meshLambertMaterial vertexColors />
          </mesh>
        ) : (
          <mesh geometry={GEOMETRIES.cube}>
            <meshBasicMaterial color={color} wireframe />
          </mesh>
        )}
      </group>
    )
  }

  return (
    <mesh
      ref={ref}
      geometry={geo}
      position={[obj.x, obj.y, obj.z]}
      rotation={[obj.rotX, obj.rotY, obj.rotZ]}
      scale={[obj.scaleX, obj.scaleY, obj.scaleZ]}
    >
      {placedLook ? (
        <meshStandardMaterial
          color={color}
          roughness={0.7}
          metalness={obj.material === 'gold' ? 0.8 : 0.05}
          transparent={obj.material === 'glass'}
          opacity={obj.material === 'glass' ? 0.45 : 1}
        />
      ) : (
        <meshStandardMaterial
          color={color}
          roughness={0.35}
          metalness={0.3}
          emissive={color}
          emissiveIntensity={0.2}
        />
      )}
    </mesh>
  )
}

// ── Held Item Ghost Preview (Minecraft-style placement spot) ─────────

function HeldItemPreview() {
  const item = useHeldItemStore((s) => s.item)
  const carryingId = useHeldItemStore((s) => s.carryingId)
  const groupRef = useRef<THREE.Group>(null!)

  const geo = useMemo(() => {
    if (!item) return GEOMETRIES.cube
    if (item.kind === 'block') return GEOMETRIES.cube
    if (item.kind === 'shape') return getGeometry(item.shape.id)
    return GEOMETRIES.cube
  }, [item])

  const color = useMemo(() => {
    if (!item) return new THREE.Color('#ffffff')
    if (item.kind === 'block') return new THREE.Color(item.block.color)
    if (item.kind === 'shape') return new THREE.Color(item.color)
    if (item.kind === 'terrain') return new THREE.Color(item.op === 'dig' ? '#ff6b7a' : item.color)
    if (item.kind === 'sound') return new THREE.Color(SOUND_COLORS[item.media])
    return new THREE.Color('#9fe8ff')
  }, [item])

  useFrame((state) => {
    if (!groupRef.current || !item || carryingId) return
    if (item.kind === 'terrain') {
      // The exact cell a dig/fill would change; nothing shown when there isn't one
      const c = computeTerrainTarget(item, interiorController.state)
      groupRef.current.visible = !!c
      if (!c) return
      groupRef.current.position.set(c.x, c.y, c.z)
      groupRef.current.rotation.set(0, 0, 0)
      const s = 1.04 + Math.sin(state.clock.elapsedTime * 4) * 0.015
      groupRef.current.scale.set(s, s, s)
      return
    }
    groupRef.current.visible = true
    const target = computePlacementTarget(item, interiorController.state)
    groupRef.current.position.set(target.x, target.y, target.z)
    groupRef.current.rotation.set(0, target.rotY, 0)
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 4) * 0.015
    const s = target.scale * pulse
    groupRef.current.scale.set(s, s, s)
  })

  if (!item || carryingId) return null

  if (item.kind === 'sound') {
    // A see-through orb where the new one will stand (it floats 0.6 above its spot, like the real one)
    return (
      <group ref={groupRef}>
        <mesh geometry={ORB_GEO} position={[0, 0.6, 0]}>
          <meshBasicMaterial color={color} transparent opacity={0.5} depthWrite={false} />
        </mesh>
        <mesh geometry={RING_GEO} position={[0, 0.6, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <meshBasicMaterial color={color} transparent opacity={0.65} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    )
  }

  return (
    <group ref={groupRef}>
      {item.kind === 'model' ? (
        <ModelBoundary fallback={<mesh geometry={GEOMETRIES.cube}><meshBasicMaterial color="#9fe8ff" wireframe transparent opacity={0.6} /></mesh>}>
          <Suspense fallback={<mesh geometry={GEOMETRIES.cube}><meshBasicMaterial color="#9fe8ff" wireframe transparent opacity={0.6} /></mesh>}>
            <GeneratedModel asset={item.file} />
          </Suspense>
        </ModelBoundary>
      ) : (
        <mesh geometry={geo} renderOrder={item.kind === 'terrain' ? 10 : 0}>
          <meshStandardMaterial
            color={color}
            roughness={0.5}
            metalness={0.1}
            emissive={color}
            emissiveIntensity={0.25}
            transparent
            opacity={item.kind === 'terrain' ? 0.3 : 0.52}
            depthWrite={false}
            depthTest={item.kind !== 'terrain'}
          />
        </mesh>
      )}
      {/* Terrain targets sit in the ground and behind the avatar: draw their outline over everything */}
      <mesh geometry={geo} scale={[1.02, 1.02, 1.02]} renderOrder={item.kind === 'terrain' ? 11 : 0}>
        <meshBasicMaterial color={color} wireframe transparent opacity={item.kind === 'terrain' ? 0.95 : 0.65} depthWrite={false} depthTest={item.kind !== 'terrain'} />
      </mesh>
    </group>
  )
}

// ── Child World Portals (Worlds within Worlds — Recursive CRDTs) ─────

/** The key that goes through a portal right now (follows a remap). */
function PortalKey() {
  return <>{useKeyLabel('kick')}</>
}

function ChildWorldPortal({ world }: { world: WorldEntry }) {
  const groupRef = useRef<THREE.Group>(null!)
  const ringRef = useRef<THREE.Mesh>(null!)
  const voxelTerrain = useWorldStore((s) => s.voxelTerrain)
  const color = useMemo(() => new THREE.Color(world.color), [world.color])

  const basePos = useMemo(() => {
    const x = world.resolvedPosition.x
    const z = world.resolvedPosition.z
    let y = Math.max(0, world.resolvedPosition.y)
    if (voxelTerrain) {
      y = placeOnTerrain(voxelTerrain, [x + voxelTerrain.size[0] / 2, 0, z + voxelTerrain.size[2] / 2]).y
    }
    return { x, y: y + 1.35, z }
  }, [world.resolvedPosition.x, world.resolvedPosition.y, world.resolvedPosition.z, voxelTerrain])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    if (groupRef.current) {
      groupRef.current.position.y = basePos.y + Math.sin(t * 1.6 + basePos.x) * 0.14
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.65
    }
  })

  return (
    <group ref={groupRef} position={[basePos.x, basePos.y, basePos.z]}>
      {/* Inner portal core */}
      <mesh>
        <sphereGeometry args={[0.62, 24, 24]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={world.solidified ? 1.1 : 0.55}
          roughness={0.2}
          metalness={0.1}
          wireframe={!world.solidified}
        />
      </mesh>
      {/* Translucent outer aura */}
      <mesh>
        <sphereGeometry args={[1.05, 16, 16]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.2}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      {/* Spinning orbital ring */}
      <mesh ref={ringRef} rotation={[Math.PI * 0.38, 0, 0]}>
        <torusGeometry args={[1.25, 0.03, 8, 48]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.7}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <Html
        position={[0, 1.3, 0]}
        center
        distanceFactor={9}
        zIndexRange={[10, 0]}
        style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
      >
        <div className="child-world-portal-label">
          <div className="child-world-portal-label__name">🌀 {world.name}</div>
          <div className="child-world-portal-label__hint">Step close &amp; press <PortalKey /> / Enter</div>
        </div>
      </Html>
    </group>
  )
}

function ChildWorldPortals({ parentWorldId }: { parentWorldId: string }) {
  const worlds = useUniverseStore((s) => s.worlds)
  const meta = useWorldStore((s) => s.meta)
  const parentOfCurrentId = worlds.get(parentWorldId)?.parentWorldId ?? meta?.parentWorldId
  const parentOfCurrent = parentOfCurrentId ? worlds.get(parentOfCurrentId) : undefined
  const children = useMemo(
    () => Array.from(worlds.values()).filter((w) => w.parentWorldId === parentWorldId),
    [worlds, parentWorldId],
  )
  return (
    <>
      {parentOfCurrentId && (
        <ParentWorldPortal
          parentName={parentOfCurrent?.name ?? 'Parent World'}
          parentColor={parentOfCurrent?.color ?? '#9fe8ff'}
        />
      )}
      {children.map((w) => (
        <ChildWorldPortal key={w.id} world={w} />
      ))}
    </>
  )
}

function ParentWorldPortal({ parentName, parentColor }: { parentName: string; parentColor: string }) {
  const groupRef = useRef<THREE.Group>(null!)
  const ringRef = useRef<THREE.Mesh>(null!)
  const voxelTerrain = useWorldStore((s) => s.voxelTerrain)
  const color = useMemo(() => new THREE.Color(parentColor), [parentColor])

  const basePos = useMemo(() => {
    const x = RETURN_PORTAL_XZ.x
    const z = RETURN_PORTAL_XZ.z
    let y = 0
    if (voxelTerrain) {
      y = placeOnTerrain(voxelTerrain, [x + voxelTerrain.size[0] / 2, 0, z + voxelTerrain.size[2] / 2]).y
    }
    return { x, y: y + 1.35, z }
  }, [voxelTerrain])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    if (groupRef.current) {
      groupRef.current.position.y = basePos.y + Math.sin(t * 1.4) * 0.12
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = -t * 0.55
    }
  })

  return (
    <group ref={groupRef} position={[basePos.x, basePos.y, basePos.z]}>
      <mesh>
        <octahedronGeometry args={[0.58, 1]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.95}
          roughness={0.2}
          metalness={0.15}
        />
      </mesh>
      <mesh>
        <sphereGeometry args={[1.05, 16, 16]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.18}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={ringRef} rotation={[Math.PI * 0.5, 0, 0]}>
        <torusGeometry args={[1.3, 0.035, 8, 48]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.75}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <Html
        position={[0, 1.35, 0]}
        center
        distanceFactor={9}
        zIndexRange={[10, 0]}
        style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
      >
        <div className="child-world-portal-label child-world-portal-label--return">
          <div className="child-world-portal-label__name">↑ Return to {parentName}</div>
          <div className="child-world-portal-label__hint">Step close &amp; press <PortalKey /> / Enter</div>
        </div>
      </Html>
    </group>
  )
}

// ── Ground Grid ──────────────────────────────────────────────────────

function GroundGrid({ worldColor }: { worldColor: string }) {
  const color = useMemo(() => new THREE.Color(worldColor).multiplyScalar(0.3), [worldColor])

  return (
    <group>
      {/* Ground plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial
          color="#0a0a1a"
          roughness={0.95}
          metalness={0.05}
          transparent
          opacity={0.8}
        />
      </mesh>

      {/* Grid */}
      <gridHelper
        args={[40, 40, color, color]}
        position={[0, 0, 0]}
      />
    </group>
  )
}

// ── Sky Dome ─────────────────────────────────────────────────────────

function SkyDome({ worldColor, sky }: { worldColor: string; sky: BlueprintSky | null }) {
  const ref = useRef<THREE.Mesh>(null!)
  // Created once and mutated: swapping the uniforms object after the first compile wouldn't reach the GPU
  const uniforms = useMemo(
    () => ({ uSkyColor: { value: new THREE.Color() }, uHorizonColor: { value: new THREE.Color() }, uSrgb: { value: 0 } }),
    [],
  )

  useEffect(() => {
    if (sky) {
      uniforms.uSkyColor.value.set(sky.zenith)
      uniforms.uHorizonColor.value.set(sky.horizon)
      uniforms.uSrgb.value = 1
    } else {
      // Old rooms: dark, desaturated version of the world color
      const hsl = { h: 0, s: 0, l: 0 }
      new THREE.Color(worldColor).getHSL(hsl)
      uniforms.uSkyColor.value.setHSL(hsl.h, hsl.s * 0.3, 0.03)
      uniforms.uHorizonColor.value.set(worldColor).multiplyScalar(0.15)
      uniforms.uSrgb.value = 0
    }
  }, [sky, worldColor, uniforms])

  return (
    <mesh ref={ref} scale={[-1, 1, 1]}>
      <sphereGeometry args={[300, 32, 16]} />
      <shaderMaterial
        vertexShader={/* glsl */ `
          varying vec3 vWorldPosition;
          void main() {
            vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `}
        fragmentShader={/* glsl */ `
          uniform vec3 uSkyColor;
          uniform vec3 uHorizonColor;
          uniform float uSrgb;
          varying vec3 vWorldPosition;
          void main() {
            float h = normalize(vWorldPosition).y;
            float t = smoothstep(-0.1, 0.5, h);
            vec3 color = mix(uHorizonColor, uSkyColor, t);
            gl_FragColor = vec4(color, 1.0);
            // Match what lit materials and fog show for the same color
            if (uSrgb > 0.5) gl_FragColor = linearToOutputTexel(gl_FragColor);
          }
        `}
        uniforms={uniforms}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  )
}

// ── Main Component ───────────────────────────────────────────────────

export function WorldInterior() {
  const meta = useWorldStore((s) => s.meta)
  const objects = useWorldStore((s) => s.objects)
  const loaded = useWorldStore((s) => s.loaded)
  const activeWorldId = useUniverseStore((s) => s.activeWorldId)
  const atmo = useAtmosphere()

  const worldColor = meta?.color ?? '#6b3fa0'
  // Worlds are small and the camera can fly far above them, so fog only touches the extreme distance (any nearer turned the terrain dark from altitude)
  const fogColor = useMemo(() => new THREE.Color(worldColor).multiplyScalar(0.15), [worldColor])
  const objectList = useMemo(() => Array.from(objects.values()), [objects])
  // Living creations groan, step and speak too (Life & minds)

  if (!activeWorldId || !loaded) return null

  return (
    <group>
      {/* Sky dome */}
      <SkyDome worldColor={worldColor} sky={atmo?.sky ?? null} />

      {/* Ground grid */}
      <GroundGrid worldColor={worldColor} />

      {/* Planner blueprint: walkable voxel terrain + wireframe assets */}
      <WorldTerrain />
      <GhostPreview />

      {/* The world's game, outlined for its creator and builders (Phase 10) */}
      <GameOutlines />
      {/* The game being played or watched: the ring, match things, the watched match (Phase 10) */}
      <MatchWorld />
      <WatchWorld />

      {/* Placed objects from CRDT (pictures, sounds and signs have their own renderers, M5) */}
      {objectList.map((obj) =>
        obj.type === 'picture' ? (
          <PictureObject key={obj.id} obj={obj} fogFar={atmo?.fogFar ?? 200} />
        ) : obj.type === 'sound' ? (
          <SoundObject key={obj.id} obj={obj} fogFar={atmo?.fogFar ?? 200} />
        ) : obj.type === 'sign' ? (
          <SignObject key={obj.id} obj={obj} fogFar={atmo?.fogFar ?? 200} />
        ) : isLiving(obj) ? (
          <LivingModel key={obj.id} obj={obj} fogFar={atmo?.fogFar ?? 200} />
        ) : (
          <PlacedObjectMesh key={obj.id} obj={obj} worldColor={worldColor} fogFar={atmo?.fogFar ?? 200} />
        ),
      )}
      {/* The world's music / ambient sound and the ears (on your character) live in MusicDriver */}

      {/* Nested child worlds planted inside this world */}
      <ChildWorldPortals parentWorldId={activeWorldId} />

      {/* Origin's own fixed places: the Mana Well, the Wellkeeper, the card portal, the door (Phase 11) */}
      {activeWorldId === ORIGIN_WORLD_ID && <OriginInterior />}

      {/* Live ghost preview of the item held in hand */}
      <HeldItemPreview />

      {/* Lighting: the blueprint's sun + ambient in voxel worlds, world-palette tint in the old rooms */}
      {atmo ? (
        <>
          <ambientLight color={atmo.sky.ambient.color} intensity={atmo.sky.ambient.intensity} />
          <directionalLight
            position={atmo.sky.sun.dir.map((v) => v * 40) as [number, number, number]}
            intensity={atmo.sky.sun.intensity}
            color={atmo.sky.sun.color}
            castShadow={false}
          />
        </>
      ) : (
        <>
          <ambientLight intensity={0.25} color={worldColor} />
          <directionalLight position={[5, 10, 5]} intensity={0.6} color="#ffffff" castShadow={false} />
          <pointLight position={[0, 8, 0]} intensity={0.5} color={worldColor} distance={20} decay={2} />
        </>
      )}

      {/* Voxel worlds' fog is set in Scene (horizon color, distance from the sky); the old rooms keep this one */}
      {!atmo && <fog attach="fog" args={[fogColor, 400, 1200]} />}
    </group>
  )
}
