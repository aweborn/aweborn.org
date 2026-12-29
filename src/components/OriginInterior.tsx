/**
 * Origin's inside (Phase 11, slice 1): the four fixed places every visitor finds there.
 *
 *   - the Mana Well: its level is the universal pool (the same number the sky is drawn from)
 *   - the Wellkeeper beside it: talking to him opens the giving sheet (WellkeeperSheet)
 *   - the card portal: leads to the world of the last card tapped (lib/lastCard)
 *   - the door: back out to space
 *
 * Where they stand and how close a player has to be is in shared/origin-interior.ts; the
 * interior loop (Scene → InteriorSystem) decides which one is in reach and what the
 * button does. This file only draws them. Plain shapes, no models and no textures, so
 * Origin costs a first visit nothing to load (Q9).
 */
import { Firstlight } from './Firstlight'
import { useProgressStore } from '../stores/progressStore'
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import {
  ORIGIN_FIXTURES, WELLKEEPER_NAME, WELL_RADIUS, WELL_RIM_HEIGHT, wellFill, wellWords,
  type OriginFixtureId,
} from '@aweborn/shared/origin-interior'
import { useUniverseStore } from '../stores/universeStore'
import { useWorldStore } from '../stores/worldStore'
import { useOriginStore } from '../stores/originStore'
import { useChatStore } from '../stores/chatStore'
import { placeOnTerrain } from '../stores/worldVoxels'
import { useKeyLabel } from '../stores/keybindingStore'
import { useLastCard } from '../lib/lastCard'
import { interiorController } from '../systems/InteriorController'

const GOLD = '#e8b94a'
const STONE = '#5c5670'
const SEALED = '#8d88a6'

/** The ground's height under a fixed place (0 until Origin's builders shape terrain there). */
function useGroundY(id: OriginFixtureId): number {
  const voxelTerrain = useWorldStore((s) => s.voxelTerrain)
  const { x, z } = ORIGIN_FIXTURES[id]
  return useMemo(
    () => (voxelTerrain ? placeOnTerrain(voxelTerrain, [x + voxelTerrain.size[0] / 2, 0, z + voxelTerrain.size[2] / 2]).y : 0),
    [voxelTerrain, x, z],
  )
}

/** A name and one line under it, floating over a place. The second line is what to do there. */
function PlaceLabel({ y, name, children }: { y: number; name: string; children?: React.ReactNode }) {
  return (
    <Html
      position={[0, y, 0]}
      center
      distanceFactor={12}
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
    >
      <div className="child-world-portal-label origin-place-label">
        <div className="child-world-portal-label__name">{name}</div>
        {children && <div className="child-world-portal-label__hint">{children}</div>}
      </div>
    </Html>
  )
}

/** "Press C" at a desk, "Tap TALK" on a phone (the button the touch layer shows in reach). */
function UseHint({ button }: { button: string }) {
  const key = useKeyLabel('kick')
  return (
    <>
      <span className="origin-hint origin-hint--keys">Press {key}</span>
      <span className="origin-hint origin-hint--touch">Tap {button}</span>
    </>
  )
}

function ManaWell() {
  const y = useGroundY('well')
  const fill = useUniverseStore((s) => wellFill(s.mana))
  const { x, z } = ORIGIN_FIXTURES.well
  const surface = useRef<THREE.Mesh>(null!)
  // The mana stands between the bottom of the shaft and just under the rim
  const level = 0.12 + (fill ?? 0.5) * (WELL_RIM_HEIGHT - 0.24)
  const glow = fill === null ? 0.6 : 0.35 + fill * 1.4
  const pillar = 0.8 + (fill ?? 0.5) * 5

  useFrame((state) => {
    if (surface.current) surface.current.position.y = level + Math.sin(state.clock.elapsedTime * 1.3) * 0.015
  })

  return (
    <group position={[x, y, z]}>
      {/* The stone ring: open at the top so the mana shows */}
      <mesh position={[0, WELL_RIM_HEIGHT / 2, 0]}>
        <cylinderGeometry args={[WELL_RADIUS, WELL_RADIUS * 1.08, WELL_RIM_HEIGHT, 28, 1, true]} />
        <meshStandardMaterial color={STONE} roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, WELL_RIM_HEIGHT, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[WELL_RADIUS * 0.82, WELL_RADIUS * 1.04, 28]} />
        <meshStandardMaterial color="#77708c" roughness={0.85} />
      </mesh>
      {/* The mana: its height and its light are the pool's level */}
      <mesh ref={surface} position={[0, level, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[WELL_RADIUS * 0.84, 28]} />
        <meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={glow} roughness={0.25} toneMapped={false} />
      </mesh>
      {/* A column of light over the well, as tall as the pool is full: the level reads from across the
          room, and from a phone held upright, where the surface itself is hidden by the rim */}
      <mesh position={[0, level + pillar / 2, 0]}>
        <cylinderGeometry args={[WELL_RADIUS * 0.5, WELL_RADIUS * 0.78, pillar, 20, 1, true]} />
        <meshBasicMaterial
          color={GOLD}
          transparent
          opacity={fill === null ? 0.12 : 0.08 + fill * 0.2}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <pointLight position={[0, WELL_RIM_HEIGHT + 0.6, 0]} color={GOLD} intensity={glow * 1.6} distance={12} decay={2} />
      <PlaceLabel y={WELL_RIM_HEIGHT + 1.5} name="The Mana Well">
        {wellWords(fill) || 'Everything made in Aweborn draws from it'}
      </PlaceLabel>
    </group>
  )
}

function Wellkeeper() {
  const y = useGroundY('wellkeeper')
  const near = useOriginStore((s) => s.near === 'wellkeeper')
  const { x, z, reach } = ORIGIN_FIXTURES.wellkeeper
  const lantern = useRef<THREE.Mesh>(null!)
  // He faces where people arrive from
  const facing = Math.atan2(0 - x, 8 - z)

  useFrame((state) => {
    if (lantern.current) lantern.current.position.y = 1.15 + Math.sin(state.clock.elapsedTime * 1.1) * 0.06
  })

  // A tap or click on him works too, from a few steps away (a touch target, not only the button)
  const talk = () => {
    const s = interiorController.state
    if (Math.hypot(s.x - x, s.z - z) <= reach * 2.5) useOriginStore.getState().setTalking(true)
    else useChatStore.getState().showNotice('Walk up to the Wellkeeper to talk.')
  }

  return (
    <group position={[x, y, z]} rotation={[0, facing, 0]} onClick={talk}>
      {/* A robe, a head, a hood's brim: plain shapes, like every player's capsule */}
      <mesh position={[0, 0.75, 0]}>
        <coneGeometry args={[0.52, 1.5, 14]} />
        <meshStandardMaterial color="#6b4a1f" emissive="#3a2408" emissiveIntensity={0.4} roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.62, 0]}>
        <sphereGeometry args={[0.27, 16, 16]} />
        <meshStandardMaterial color="#f0d9b0" emissive="#f0d9b0" emissiveIntensity={0.25} roughness={0.6} />
      </mesh>
      <mesh position={[0, 1.78, 0]} rotation={[0.25, 0, 0]}>
        <coneGeometry args={[0.36, 0.42, 14]} />
        <meshStandardMaterial color="#6b4a1f" roughness={0.8} />
      </mesh>
      {/* His lantern holds a little of the well's light */}
      <mesh ref={lantern} position={[0.5, 1.15, 0.25]}>
        <sphereGeometry args={[0.13, 12, 12]} />
        <meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={near ? 2.4 : 1.4} toneMapped={false} />
      </mesh>
      {/* An unseen, larger shape so a thumb can hit him */}
      <mesh position={[0, 1, 0]} visible={false}>
        <cylinderGeometry args={[0.8, 0.8, 2.2, 8]} />
        <meshBasicMaterial />
      </mesh>
      <group rotation={[0, -facing, 0]}>
        <PlaceLabel y={3.0} name={WELLKEEPER_NAME}>
          {near ? <UseHint button="TALK" /> : 'Keeper of the Mana Well'}
        </PlaceLabel>
      </group>
    </group>
  )
}

function CardPortal() {
  const y = useGroundY('cardPortal')
  const card = useLastCard((s) => s.card)
  // Lit but sealed for someone who has not yet left and flown (Q1b): the card's world is reached by flying first
  const sealed = useProgressStore((s) => !!s.view && !s.view.requiredDone)
  const near = useOriginStore((s) => s.near === 'cardPortal')
  const { x, z } = ORIGIN_FIXTURES.cardPortal
  const ring = useRef<THREE.Mesh>(null!)
  const color = useMemo(() => new THREE.Color(card?.color ?? SEALED), [card?.color])
  // It stands upright and faces where people arrive from
  const facing = Math.atan2(0 - x, 8 - z)

  useFrame((state) => {
    if (ring.current) ring.current.rotation.z = state.clock.elapsedTime * (card ? 0.5 : 0.08)
  })

  return (
    <group position={[x, y, z]}>
      <group position={[0, 1.55, 0]} rotation={[0, facing, 0]}>
        <mesh ref={ring}>
          <torusGeometry args={[1.25, 0.09, 10, 40]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={card ? 1.3 : 0.25} roughness={0.3} />
        </mesh>
        {/* Lit with the card's colour when there is one; a dim veil when no card has been tapped */}
        <mesh>
          <circleGeometry args={[1.18, 32]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={card ? 0.42 : 0.1}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      </group>
      {/* Two stones it stands on */}
      <mesh position={[0, 0.12, 0]}>
        <boxGeometry args={[2.2, 0.24, 0.7]} />
        <meshStandardMaterial color={STONE} roughness={0.9} />
      </mesh>
      <PlaceLabel y={3.35} name={card ? `🌀 ${card.name}` : 'The card portal'}>
        {card ? (sealed ? 'Sealed until you have flown' : near ? <UseHint button="ENTER" /> : 'Your last card leads here') : 'Tap a card and its world opens here'}
      </PlaceLabel>
    </group>
  )
}

function OriginDoor() {
  const y = useGroundY('door')
  const near = useOriginStore((s) => s.near === 'door')
  const { x, z } = ORIGIN_FIXTURES.door
  return (
    <group position={[x, y, z]}>
      {/* Two posts and a lintel around a sheet of starlight */}
      <mesh position={[-1.15, 1.3, 0]}>
        <boxGeometry args={[0.4, 2.6, 0.5]} />
        <meshStandardMaterial color={STONE} roughness={0.9} />
      </mesh>
      <mesh position={[1.15, 1.3, 0]}>
        <boxGeometry args={[0.4, 2.6, 0.5]} />
        <meshStandardMaterial color={STONE} roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.8, 0]}>
        <boxGeometry args={[2.9, 0.4, 0.55]} />
        <meshStandardMaterial color={STONE} roughness={0.9} />
      </mesh>
      {/* The opening is light, not a wall: the camera can end up behind the door and must see through it */}
      <mesh position={[0, 1.3, 0]}>
        <planeGeometry args={[1.9, 2.6]} />
        <meshBasicMaterial
          color="#9fe8ff"
          transparent
          opacity={near ? 0.34 : 0.16}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <PlaceLabel y={3.6} name="↑ Out to the stars">
        {near ? <UseHint button="LEAVE" /> : 'The way back to space'}
      </PlaceLabel>
    </group>
  )
}

export function OriginInterior() {
  return (
    <>
      <ManaWell />
      <Wellkeeper />
      <CardPortal />
      <OriginDoor />
      <Firstlight />
    </>
  )
}
