import { useRef, useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { targetLock } from '../systems/TargetLock'
import { flightController } from '../systems/FlightController'

/**
 * The arrival effect: a bright flash and a burst of sparks where a card or
 * link has just landed you (TeleportSystem asks for it). It was also the
 * warp's charge streaks and leap flash until warp was removed (2026-12-31).
 */

const ARRIVAL_PARTICLE_COUNT = 24

export function ArrivalEffect() {
  const arrivalRef = useRef<THREE.Points>(null!)
  const flashRef = useRef<THREE.Mesh>(null!)
  const arrivalTimer = useRef(0)

  // ── Arrival particles geometry ──
  const arrivalGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const positions = new Float32Array(ARRIVAL_PARTICLE_COUNT * 3)
    const velocities: THREE.Vector3[] = []
    for (let i = 0; i < ARRIVAL_PARTICLE_COUNT; i++) {
      // Random outward direction
      velocities.push(new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
      ).normalize().multiplyScalar(3 + Math.random() * 4))
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const alphas = new Float32Array(ARRIVAL_PARTICLE_COUNT)
    geo.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1))
    ;(geo as any)._velocities = velocities
    return geo
  }, [])

  const arrivalMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float alpha;
      varying float vAlpha;
      void main() {
        vAlpha = alpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(3.0, 16.0 / -mvPos.z);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = 1.0 - d * 2.0;
        vec3 color = vec3(1.0, 0.95, 0.8);
        gl_FragColor = vec4(color * 2.5, vAlpha * glow * glow);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }), [])

  useEffect(() => () => {
    arrivalGeo.dispose(); arrivalMat.dispose()
  }, [arrivalGeo, arrivalMat])

  useFrame((_state, delta) => {
    const playerPos = flightController.position

    // ── A card or link has just landed the player ──
    if (targetLock.consumeArrivalEffect()) {
      arrivalTimer.current = 0.8 // Start arrival particle animation
      // Initialize arrival particles at player position
      const posArr = arrivalGeo.attributes.position.array as Float32Array
      for (let i = 0; i < ARRIVAL_PARTICLE_COUNT; i++) {
        posArr[i * 3] = playerPos.x
        posArr[i * 3 + 1] = playerPos.y
        posArr[i * 3 + 2] = playerPos.z
      }
      arrivalGeo.attributes.position.needsUpdate = true
    }

    // ── Flash on arrival ──
    if (flashRef.current) {
      if (arrivalTimer.current > 0) {
        flashRef.current.visible = true
        flashRef.current.position.copy(playerPos)
        flashRef.current.scale.setScalar(2 + (0.8 - arrivalTimer.current) * 4)
        ;(flashRef.current.material as THREE.MeshBasicMaterial).opacity = arrivalTimer.current * 0.8
      } else {
        flashRef.current.visible = false
      }
    }

    // ── Arrival particles ──
    if (arrivalRef.current) {
      if (arrivalTimer.current > 0) {
        arrivalRef.current.visible = true
        arrivalTimer.current = Math.max(0, arrivalTimer.current - delta)

        const posArr = arrivalGeo.attributes.position.array as Float32Array
        const alphaArr = arrivalGeo.attributes.alpha.array as Float32Array
        const velocities = (arrivalGeo as any)._velocities as THREE.Vector3[]

        for (let i = 0; i < ARRIVAL_PARTICLE_COUNT; i++) {
          posArr[i * 3] += velocities[i].x * delta
          posArr[i * 3 + 1] += velocities[i].y * delta
          posArr[i * 3 + 2] += velocities[i].z * delta
          alphaArr[i] = arrivalTimer.current * 1.2
        }
        arrivalGeo.attributes.position.needsUpdate = true
        arrivalGeo.attributes.alpha.needsUpdate = true
      } else {
        arrivalRef.current.visible = false
      }
    }
  })

  return (
    <>
      {/* Flash — bright sphere on arrival */}
      <mesh ref={flashRef} visible={false}>
        <sphereGeometry args={[0.5, 16, 16]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Arrival particles — burst outward on landing */}
      <points ref={arrivalRef} geometry={arrivalGeo} material={arrivalMat} visible={false} />
    </>
  )
}
