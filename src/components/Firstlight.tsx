import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { FIRSTLIGHT, plotSpots, stepPlace, type Spot } from '@aweborn/shared/firstlight'
import { useTutorialStore } from '../stores/tutorialStore'

/**
 * Firstlight, drawn (Phase 11, slice 3): the lane a learner starts in alone, its two lights,
 * the gate, the green with its plots, and the practice blocks this player has set down.
 *
 * Plain shapes only: no models, no textures (Q9, to hold first load). The village's houses,
 * trees and teachers are built later inside Origin with the game's own tools; what is here is
 * what the required tutorial needs to exist before anyone has built anything. Where things
 * stand is `shared/firstlight.ts`.
 */

const STONE = '#3a3442'
const GLOW = '#ffd27a'
const PLOT = '#5b6b4a'

/** A standing light: bright when it is where the current step leads, a low glow otherwise. */
function Light({ at, on, label }: { at: Spot; on: boolean; label?: string }) {
  const beam = useRef<THREE.Mesh>(null!)
  useFrame((state) => {
    if (beam.current) beam.current.scale.y = on ? 1 + Math.sin(state.clock.elapsedTime * 2.2) * 0.08 : 0.25
  })
  return (
    <group position={[at.x, 0, at.z]}>
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.22, 0.3, 0.9, 10]} />
        <meshStandardMaterial color={STONE} roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.05, 0]}>
        <sphereGeometry args={[0.32, 14, 14]} />
        <meshStandardMaterial color={GLOW} emissive={GLOW} emissiveIntensity={on ? 2.2 : 0.5} />
      </mesh>
      {/* A column of light a learner can see from the far end of the lane, over their own character */}
      <mesh ref={beam} position={[0, 4, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 6, 8, 1, true]} />
        <meshBasicMaterial color={GLOW} transparent opacity={on ? 0.5 : 0.12} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {on && <pointLight position={[0, 1.6, 0]} color={GLOW} intensity={6} distance={14} />}
      {label && on && (
        <Html position={[0, 2.2, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}>
          <div className="child-world-portal-label origin-place-label"><div className="child-world-portal-label__name">{label}</div></div>
        </Html>
      )}
    </group>
  )
}

/** Low stones along both sides of the lane: they say "this way" without a word. */
function Lane() {
  const stones = useMemo(() => {
    const out: [number, number][] = []
    for (let z = FIRSTLIGHT.start.z + 2; z >= FIRSTLIGHT.gate.z + 2; z -= 4) out.push([-3, z], [3, z])
    return out
  }, [])
  return (
    <>
      {stones.map(([x, z]) => (
        <mesh key={`${x}:${z}`} position={[x, 0.2, z]}>
          <boxGeometry args={[0.5, 0.4, 0.5]} />
          <meshStandardMaterial color={STONE} roughness={0.95} />
        </mesh>
      ))}
    </>
  )
}

/** The gate between the lane and the village: two posts and a lintel, wide enough to sprint through. */
function Gate({ on }: { on: boolean }) {
  const { x, z } = FIRSTLIGHT.gate
  return (
    <group position={[x, 0, z]}>
      {[-2.2, 2.2].map((dx) => (
        <mesh key={dx} position={[dx, 1.6, 0]}>
          <boxGeometry args={[0.5, 3.2, 0.5]} />
          <meshStandardMaterial color={STONE} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 3.35, 0]}>
        <boxGeometry args={[5.4, 0.4, 0.6]} />
        <meshStandardMaterial color={STONE} emissive={GLOW} emissiveIntensity={on ? 0.9 : 0.15} roughness={0.8} />
      </mesh>
      <Html position={[0, 4.1, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}>
        <div className="child-world-portal-label origin-place-label"><div className="child-world-portal-label__name">Firstlight</div></div>
      </Html>
    </group>
  )
}

/** The plots around the green. The player's own is lit, and brighter while the block is the step in hand. */
function Plots({ mine, on }: { mine: Spot | null; on: boolean }) {
  const spots = useMemo(() => plotSpots(), [])
  const s = FIRSTLIGHT.plotSize
  return (
    <>
      {spots.map((p) => {
        const own = !!mine && mine.x === p.x && mine.z === p.z
        return (
          <group key={`${p.x}:${p.z}`} position={[p.x, 0, p.z]}>
            <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[s, s]} />
              <meshStandardMaterial color={own ? GLOW : PLOT} emissive={own ? GLOW : '#000000'} emissiveIntensity={own ? (on ? 0.9 : 0.35) : 0} roughness={0.9} transparent opacity={own ? 0.8 : 0.55} />
            </mesh>
            {own && (
              <Html position={[0, 1.6, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}>
                <div className="child-world-portal-label origin-place-label"><div className="child-world-portal-label__name">Your plot</div></div>
              </Html>
            )}
          </group>
        )
      })}
    </>
  )
}

export function Firstlight() {
  const step = useTutorialStore((s) => s.step)
  const plot = useTutorialStore((s) => s.plot)
  const practice = useTutorialStore((s) => s.practice)
  const at = step && plot ? stepPlace(step, plot) : null
  const is = (p: Spot) => !!at && at.x === p.x && at.z === p.z
  return (
    <group>
      <Lane />
      <Light at={FIRSTLIGHT.walkLight} on={is(FIRSTLIGHT.walkLight)} />
      <Light at={FIRSTLIGHT.sprintLight} on={is(FIRSTLIGHT.sprintLight)} />
      <Gate on={step === 'village'} />
      <Plots mine={plot} on={step === 'place'} />
      {/* The way out, shown from the village while leaving is the step in hand */}
      {step === 'leave' && (
        <mesh position={[FIRSTLIGHT.door.x, 6, FIRSTLIGHT.door.z]}>
          <cylinderGeometry args={[0.2, 0.2, 6, 8, 1, true]} />
          <meshBasicMaterial color={GLOW} transparent opacity={0.45} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {practice.map((b) => (
        <mesh key={b.id} position={[b.x, b.y, b.z]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color={b.color} roughness={0.85} />
        </mesh>
      ))}
    </group>
  )
}
