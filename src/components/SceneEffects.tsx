import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'

/**
 * The scene's post-processing (bloom and vignette), in a file of its own so its library
 * (about a sixth of the game's code) loads after the scene is up, and never on a device
 * whose quality tier has bloom off (Scene.tsx mounts this lazily).
 */
export default function SceneEffects({ isInWorld }: { isInWorld: boolean }) {
  return (
    <EffectComposer multisampling={0}>
      <Bloom luminanceThreshold={0.35} luminanceSmoothing={0.9} intensity={isInWorld ? 0.8 : 1.2} mipmapBlur />
      <Vignette eskil={false} offset={0.15} darkness={isInWorld ? 0.6 : 0.8} />
    </EffectComposer>
  )
}
