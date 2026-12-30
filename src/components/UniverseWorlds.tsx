import { memo, useRef, useMemo, useEffect, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Float, Html } from '@react-three/drei'
import * as THREE from 'three'
import { useUniverseStore } from '../stores/universeStore'
import { SIGHT_DISTANCE } from '../stores/worldIndexStore'
import { heldAsGhost } from '../stores/waveStore'
import { useQualityStore, QUALITY_TIERS, activeTierIndex, useQualityTier } from '../stores/qualityStore'
import type { WorldEntry } from '@aweborn/shared/crdt-schema'
import {
  createWorldGlowMaterial,
  createHaloMaterial,
} from '../shaders/worldGlow'
import {
  createGhostMaterial,
  createGhostWireframeMaterial,
} from '../shaders/ghostShader'

/**
 * Renders all worlds from the Universe CRDT as 3D objects with LOD.
 *
 * LOD tiers (distances relative to normalized scene coordinates):
 *  - Close (< 5 units):  Full mesh with glow shader, halo, ring, label
 *    (real light comes from the shared PlanetLights pool, nearest first)
 *  - Medium (5-12 units): Billboard sprite with color glow
 *  - Far (12+ units):    Batched THREE.Points — single draw call
 *
 * Ghost worlds use the ethereal wireframe shader instead of the solid glow.
 */

// ── Scale constants ──────────────────────────────────────────────────────────
// Close stays tied to the sighting rule at every quality; Medium (billboards)
// comes from the display-quality tier (qualityStore).
const CLOSE_DIST = SIGHT_DISTANCE // Full mesh LOD (= where a world counts as sighted)
/** Far-LOD dot size in CSS pixels (not distance-attenuated, so far worlds stay visible). */
const FAR_POINT_PX = 2.5
/**
 * A close world's name label is drawn only this near. Each label is a DOM node moved every
 * frame; past about 30 u it is under 3 px tall and unreadable, but a phone looking at the
 * centre from the edge was still moving one per world within 100 u (play test 2026-12-29).
 */
const LABEL_DIST = 30

/** Deterministic hash from string → [0, 1) */
function hashString(s: string): number {
  let hash = 0
  for (let i = 0; i < s.length; i++) {
    hash = (hash << 5) - hash + s.charCodeAt(i)
  }
  return ((hash & 0xffff) / 0xffff)
}

// ── Close LOD: Full World Orb ────────────────────────────────────────

const WorldOrbClose = memo(function WorldOrbClose({ world, label }: { world: WorldEntry; label: boolean }) {
  const groupRef = useRef<THREE.Group>(null!)
  const glowMatRef = useRef<THREE.ShaderMaterial>(null!)
  const haloMatRef = useRef<THREE.ShaderMaterial>(null!)
  const ghostMatRef = useRef<THREE.ShaderMaterial>(null!)

  const color = useMemo(() => new THREE.Color(world.color), [world.color])
  const scenePos = useMemo(() => new THREE.Vector3(world.resolvedPosition.x, world.resolvedPosition.y, world.resolvedPosition.z), [world.resolvedPosition])
  const offset = useMemo(() => hashString(world.id) * Math.PI * 2, [world.id])
  const size = world.solidified ? 0.55 : 0.4

  // Create shader materials
  const glowMat = useMemo(() => createWorldGlowMaterial({
    color,
    intensity: world.solidified ? 1.6 : 0.8,
    ghost: !world.solidified,
  }), [color, world.solidified])

  const haloMat = useMemo(() => createHaloMaterial(
    color,
    world.solidified ? 0.35 : 0.15,
  ), [color, world.solidified])

  const ghostMat = useMemo(() => !world.solidified
    ? createGhostMaterial({ color })
    : null, [color, world.solidified])

  const wireframeMat = useMemo(() => !world.solidified
    ? createGhostWireframeMaterial(color)
    : null, [color, world.solidified])

  useEffect(() => {
    glowMatRef.current = glowMat
    haloMatRef.current = haloMat
    if (ghostMat) ghostMatRef.current = ghostMat
  }, [glowMat, haloMat, ghostMat])

  // Dispose materials on unmount
  useEffect(() => {
    return () => {
      glowMat.dispose()
      haloMat.dispose()
      ghostMat?.dispose()
      wireframeMat?.dispose()
    }
  }, [glowMat, haloMat, ghostMat, wireframeMat])

  useFrame((state) => {
    const t = state.clock.elapsedTime + offset

    // Bob animation
    if (groupRef.current) {
      groupRef.current.position.y = scenePos.y + Math.sin(t * 0.8) * 0.12
    }

    // Update shader time uniforms
    if (glowMatRef.current) glowMatRef.current.uniforms.uTime.value = t
    if (haloMatRef.current) haloMatRef.current.uniforms.uTime.value = t
    if (ghostMatRef.current) ghostMatRef.current.uniforms.uTime.value = t
  })

  return (
    <Float speed={0.5} rotationIntensity={0.08} floatIntensity={0.2}>
      <group ref={groupRef} position={[scenePos.x, scenePos.y, scenePos.z]}>
        {/* Inner core — solid or ghost */}
        {world.solidified ? (
          <mesh material={glowMat}>
            <sphereGeometry args={[size, 32, 32]} />
          </mesh>
        ) : (
          <>
            {/* Ghost base */}
            {ghostMat && (
              <mesh material={ghostMat}>
                <sphereGeometry args={[size, 24, 24]} />
              </mesh>
            )}
            {/* Wireframe overlay */}
            {wireframeMat && (
              <mesh material={wireframeMat}>
                <icosahedronGeometry args={[size * 1.02, 2]} />
              </mesh>
            )}
          </>
        )}

        {/* Outer halo */}
        <mesh material={haloMat}>
          <sphereGeometry args={[size * 2.2, 16, 16]} />
        </mesh>

        {/* Orbital ring */}
        <mesh rotation={[Math.PI * 0.4, 0, offset]}>
          <torusGeometry args={[size * 2.5, 0.015, 8, world.solidified ? 64 : 24]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={world.solidified ? 0.5 : 0.2}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>

        {/* Name label */}
        {label && <Html
          position={[0, size + 0.35, 0]}
          center
          distanceFactor={8}
          style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
        >
          <div style={{
            color: 'white',
            fontSize: '13px',
            fontFamily: 'Inter, system-ui, sans-serif',
            fontWeight: 600,
            textShadow: '0 0 8px rgba(0,0,0,0.9), 0 0 20px rgba(0,0,0,0.6)',
            textAlign: 'center',
            lineHeight: 1.3,
          }}>
            <div>{world.name}</div>
            <div style={{
              fontSize: '10px',
              fontWeight: 400,
              color: world.solidified ? '#e8b94a' : '#888',
            }}>
              {world.tier === 'adult' ? '18+' : world.solidified ? '✨ solid' : '👻 ghost'}
              {world.playerCount > 0 && ` · ${world.playerCount} 👤`}
            </div>
          </div>
        </Html>}

        {/* No per-planet pointLight (2026-10-20): see PlanetLights. */}
      </group>
    </Float>
  )
})

// ── Planet lights: a fixed pool for the nearest worlds ───────────────

/**
 * The quality tier sets how many real lights planets get (Low 0 … Ultra 8).
 * The pool size never changes while flying: lights move to the nearest close
 * worlds and spare ones sit at intensity 0. A per-planet light changed the
 * scene's light count on every fly-by, which recompiles every lit shader in
 * three.js (a hitch, worst on phones). The halo still glows on every planet.
 */
function PlanetLights({ worlds }: { worlds: WorldEntry[] }) {
  const count = useQualityTier().planetLights
  const camera = useThree((s) => s.camera)
  const lights = useRef<(THREE.PointLight | null)[]>([])
  const frame = useRef(0)

  useFrame(() => {
    if (frame.current++ % 10 !== 0 || count === 0) return
    const cam = camera.position
    const ranked = worlds
      .map((w) => {
        const p = w.resolvedPosition
        const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z
        return { w, d: dx * dx + dy * dy + dz * dz }
      })
      .sort((a, b) => a.d - b.d)
    for (let i = 0; i < count; i++) {
      const light = lights.current[i]
      if (!light) continue
      const hit = ranked[i]
      if (!hit) { light.intensity = 0; continue }
      const p = hit.w.resolvedPosition
      light.position.set(p.x, p.y, p.z)
      light.color.set(hit.w.color)
      light.intensity = hit.w.solidified ? 2.5 : 0.6
    }
  })

  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <pointLight
          key={i}
          ref={(el) => { lights.current[i] = el }}
          intensity={0}
          distance={5}
          decay={2}
        />
      ))}
    </>
  )
}

// ── Medium LOD: Billboard Sprite ─────────────────────────────────────

/** Pre-generated billboard texture (canvas) */
const billboardCanvas = (() => {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  // Radial gradient — bright center, transparent edge
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)')
  grad.addColorStop(0.2, 'rgba(255, 255, 255, 0.8)')
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.3)')
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  return canvas
})()

const billboardTexture = new THREE.CanvasTexture(billboardCanvas)

const WorldBillboard = memo(function WorldBillboard({ world }: { world: WorldEntry }) {
  const ref = useRef<THREE.Sprite>(null!)
  const scenePos = useMemo(() => new THREE.Vector3(world.resolvedPosition.x, world.resolvedPosition.y, world.resolvedPosition.z), [world.resolvedPosition])
  const color = useMemo(() => new THREE.Color(world.color), [world.color])
  const offset = useMemo(() => hashString(world.id) * Math.PI * 2, [world.id])

  const mat = useMemo(() => new THREE.SpriteMaterial({
    map: billboardTexture,
    color,
    transparent: true,
    opacity: world.solidified ? 0.8 : 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }), [color, world.solidified])

  useEffect(() => () => { mat.dispose() }, [mat])

  useFrame((state) => {
    if (ref.current) {
      const t = state.clock.elapsedTime + offset
      const pulse = 0.8 + 0.2 * Math.sin(t * 1.5)
      const baseSize = world.solidified ? 0.8 : 0.5
      ref.current.scale.setScalar(baseSize * pulse)
    }
  })

  return (
    <sprite ref={ref} material={mat} position={[scenePos.x, scenePos.y, scenePos.z]} />
  )
})

// ── Far LOD: Batched Points ──────────────────────────────────────────

function WorldPoints({ worlds }: { worlds: WorldEntry[] }) {
  const ref = useRef<THREE.Points>(null!)
  const dpr = useThree((s) => s.viewport.dpr)

  const { positions, colors } = useMemo(() => {
    const pos = new Float32Array(worlds.length * 3)
    const col = new Float32Array(worlds.length * 3)
    const tmpColor = new THREE.Color()

    worlds.forEach((w, i) => {
      pos[i * 3] = w.resolvedPosition.x
      pos[i * 3 + 1] = w.resolvedPosition.y
      pos[i * 3 + 2] = w.resolvedPosition.z

      tmpColor.set(w.color)
      // Ghosts read as fainter dots from afar.
      if (!w.solidified) tmpColor.multiplyScalar(0.45)
      col[i * 3] = tmpColor.r
      col[i * 3 + 1] = tmpColor.g
      col[i * 3 + 2] = tmpColor.b
    })

    return { positions: pos, colors: col }
  }, [worlds])

  useFrame((state) => {
    if (ref.current) {
      // Subtle twinkle via opacity
      const mat = ref.current.material as THREE.PointsMaterial
      mat.opacity = 0.6 + 0.2 * Math.sin(state.clock.elapsedTime * 0.8)
    }
  })

  if (worlds.length === 0) return null

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={FAR_POINT_PX * dpr}
        sizeAttenuation={false}
        vertexColors
        transparent
        opacity={0.7}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  )
}

// ── Aweborn Portal (Origin Star) ─────────────────────────────────────

function AwebornPortal() {
  const groupRef = useRef<THREE.Group>(null!)
  const innerRef = useRef<THREE.Mesh>(null!)

  const portalColor = useMemo(() => new THREE.Color('#e8b94a'), [])
  const glowMat = useMemo(() => createWorldGlowMaterial({
    color: portalColor,
    intensity: 2.5,
  }), [portalColor])

  const haloMat = useMemo(() => createHaloMaterial(portalColor, 0.5), [portalColor])

  useEffect(() => () => { glowMat.dispose(); haloMat.dispose() }, [glowMat, haloMat])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    glowMat.uniforms.uTime.value = t
    haloMat.uniforms.uTime.value = t

    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.1
    }
  })

  return (
    <group ref={groupRef} position={[0, 0, 0]}>
      {/* Bright core */}
      <mesh ref={innerRef} material={glowMat}>
        <sphereGeometry args={[0.8, 48, 48]} />
      </mesh>

      {/* Large halo */}
      <mesh material={haloMat}>
        <sphereGeometry args={[2.5, 24, 24]} />
      </mesh>

      {/* Double rings */}
      <mesh rotation={[Math.PI * 0.35, 0, 0]}>
        <torusGeometry args={[3.0, 0.02, 8, 128]} />
        <meshBasicMaterial
          color={portalColor}
          transparent
          opacity={0.4}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh rotation={[Math.PI * 0.55, Math.PI * 0.3, 0]}>
        <torusGeometry args={[2.2, 0.015, 8, 96]} />
        <meshBasicMaterial
          color="#6b3fa0"
          transparent
          opacity={0.3}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* Label */}
      <Html
        position={[0, 1.3, 0]}
        center
        distanceFactor={8}
        style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
      >
        <div style={{
          color: '#e8b94a',
          fontSize: '15px',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontWeight: 700,
          textShadow: '0 0 12px rgba(232,185,74,0.8), 0 0 30px rgba(0,0,0,0.8)',
          letterSpacing: '0.1em',
        }}>
          AWEBORN
        </div>
      </Html>

      {/* Bright point light */}
      <pointLight color={portalColor} intensity={4} distance={12} decay={2} />
    </group>
  )
}



// ── Main Component ───────────────────────────────────────────────────

export function UniverseWorlds() {
  const worlds = useUniverseStore((s) => s.worlds)
  const { camera } = useThree()

  // LOD state — recomputed every N frames via useFrame (not useMemo,
  // because camera.position is a mutable Vector3 whose reference never
  // changes, so React can't detect when it moves).
  const [close, setClose] = useState<WorldEntry[]>([])
  const [medium, setMedium] = useState<WorldEntry[]>([])
  const [far, setFar] = useState<WorldEntry[]>([])
  const [labelled, setLabelled] = useState<ReadonlySet<string>>(() => new Set())
  const frameCount = useRef(0)
  // What the last pass found, so React is only told when a world changes bucket. Before
  // 2026-12-29 every pass set three new arrays: six times a second every orb, billboard and
  // label re-rendered and the far points' buffers were rebuilt and re-uploaded.
  const lastLabels = useRef('')
  const ghosts = useRef(new Map<string, { from: WorldEntry; ghost: WorldEntry }>())

  useFrame(() => {
    // Throttle LOD recalc to every 10 frames (~6 times/sec at 60fps)
    frameCount.current++
    if (frameCount.current % 10 !== 0) return

    const c: WorldEntry[] = []
    const m: WorldEntry[] = []
    const f: WorldEntry[] = []
    const l: string[] = []
    const mediumDist = QUALITY_TIERS[activeTierIndex(useQualityStore.getState())].mediumDist
    const cam = camera.position

    for (const entry of worlds.values()) {
      if (entry.parentWorldId) continue // Nested worlds live inside their parent world, not in outer space
      const p = entry.resolvedPosition
      const dist = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z)
      // Solidification wave: still a Ghost until the golden front reaches it.
      let world = entry
      if (entry.solidified && heldAsGhost(entry.id, Math.hypot(p.x, p.y, p.z))) {
        // The same stand-in object each pass, so its orb is not re-rendered
        let held = ghosts.current.get(entry.id)
        if (!held || held.from !== entry) {
          held = { from: entry, ghost: { ...entry, solidified: false } }
          ghosts.current.set(entry.id, held)
        }
        world = held.ghost
      }

      if (dist < CLOSE_DIST) {
        c.push(world)
        if (dist < LABEL_DIST) l.push(entry.id)
      } else if (dist < mediumDist) {
        m.push(world)
      } else {
        f.push(world)
      }
    }

    // A bucket is told to React only when its worlds (or one of their entries) changed
    const changed = (list: WorldEntry[], prev: WorldEntry[]) => list.length !== prev.length || list.some((w, i) => w !== prev[i])
    if (changed(c, close)) setClose(c)
    if (changed(m, medium)) setMedium(m)
    if (changed(f, far)) setFar(f)
    const lk = l.join(',')
    if (lk !== lastLabels.current) { lastLabels.current = lk; setLabelled(new Set(l)) }
  })

  return (
    <group>
      {/* Aweborn Portal — always at origin, always Close LOD */}
      <AwebornPortal />

      {/* Close LOD — full mesh per world */}
      {close.map((w) => (
        <WorldOrbClose key={w.id} world={w} label={labelled.has(w.id)} />
      ))}
      <PlanetLights worlds={close} />

      {/* Medium LOD — billboard sprites */}
      {medium.map((w) => (
        <WorldBillboard key={w.id} world={w} />
      ))}

      {/* Far LOD — batched points */}
      <WorldPoints worlds={far} />
    </group>
  )
}

