import { ManaTracker } from './components/ManaTracker'
import { ChatPanel } from './components/ChatPanel'
import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType } from 'react'
import { Scene } from './components/Scene'
import { LoadingScreen } from './components/LoadingScreen'
import { HUD } from './components/HUD'
import { WorldTransition } from './components/WorldTransition'
import { OPEN_GIVE_EVENT } from './stores/hudPrefsStore'
import { stripeSceneUp } from './lib/stripe'
import { loadLateUi, warmLateCode } from './lib/lateCode'
import { Quiet } from './components/Quiet'
import { SyncBridge } from './components/SyncBridge'
import { PlantWorldPanel } from './components/PlantWorldPanel'
import { TouchDock } from './components/TouchDock'
import { TeleportToast } from './components/TeleportToast'
import { TutorialCard } from './components/TutorialCard'
import { AboutStrip } from './components/AboutStrip'
import { startFirstlight } from './systems/firstlight'
import { teleportSystem } from './systems/TeleportSystem'
import { MeshPanelGate } from './components/MeshPanelGate'
import { startWorldIndex } from './stores/worldIndexStore'
import { startProgress } from './stores/progressStore'
import { startLocationPersistence } from './stores/locationStore'
import { startWaveWatcher } from './stores/waveStore'
import { startAudio } from './audio/startAudio'
import { startSky } from './stores/skyStore'

import { CanvasErrorBoundary } from './components/CanvasErrorBoundary'
import { FallbackScene } from './components/FallbackScene'
import { markSession, noteGl } from './lib/sessionTelemetry'
import { gpu } from './lib/gpu'
import { sceneStartsStill } from './lib/welcome'

// ── The interface that loads after the scene (components/LateUi.tsx) ──
// One chunk, asked for when the first of these renders (the scene is up by then). Each keeps
// its own place in the page and its own Suspense, so the order things are stacked in is the
// same as when they were all part of the first chunk, and none can hide another while it loads.
type LateUi = typeof import('./components/LateUi')
/** The component `name` of LateUi, typed as itself, loading with that chunk. */
function late<K extends keyof LateUi>(name: K): LateUi[K] {
  const Loaded = lazy(() => loadLateUi().then((m) => ({ default: m[name] as ComponentType<object> })))
  function Late(props: object) {
    return (
      <Quiet what={name}>
        <Suspense fallback={null}>
          <Loaded {...props} />
        </Suspense>
      </Quiet>
    )
  }
  return Late as unknown as LateUi[K]
}
const CreatePanel = late('CreatePanel')
const PlannerPanel = late('PlannerPanel')
const GamePanel = late('GamePanel')
const MatchBar = late('MatchBar')
const MakingOfPanel = late('MakingOfPanel')
const LibraryPanel = late('LibraryPanel')
const HeldItemBar = late('HeldItemBar')
const PlayerActions = late('PlayerActions')
const DonationModal = late('DonationModal')
const MoreSheet = late('MoreSheet')
const WellkeeperSheet = late('WellkeeperSheet')
const TeacherSheet = late('TeacherSheet')
const GuideCard = late('GuideCard')
const LifePanel = late('LifePanel')
const MadeFromPanel = late('MadeFromPanel')
const WorldIndex = late('WorldIndex')
const CardReveal = late('CardReveal')
const PhotoMode = late('PhotoMode')
const WaveBanner = late('WaveBanner')
const SteerBanner = late('SteerBanner')
const ResearchAsk = late('ResearchAsk')
const StarCaption = late('StarCaption')
const Journey = late('Journey')
const ProgressToast = late('ProgressToast')

export default function App() {
  // Asked once, before the canvas exists (lib/gpu.ts): an error boundary can't catch three.js
  // failing to create a WebGL context.
  const webglSupported = gpu.webgl

  const [loadingProgress, setLoadingProgress] = useState(0)
  const [isLoaded, setIsLoaded] = useState(false)
  // A device with no graphics chip does not start the scene until the welcome is answered (lib/welcome.ts):
  // drawing even one frame there holds the page for seconds (docs/research/2027-01-load-speed)
  const [sceneHeld, setSceneHeld] = useState(sceneStartsStill)
  const startScene = useCallback(() => setSceneHeld(false), [])
  const [showDonationModal, setShowDonationModal] = useState(false)

  // The scene is drawn. With the welcome up (lib/welcome.ts) the game's interface waits for the
  // first touch or key; the session record's "scene up" is this moment either way.
  const handleSceneUp = useCallback(() => {
    if (webglSupported) markSession('scene')
  }, [webglSupported])

  const handleLoadComplete = useCallback(() => {
    if (webglSupported) markSession('scene') // kept the first time only: a no-op after handleSceneUp
    stripeSceneUp() // from here on, sighting Origin may load Stripe's script (lib/stripe.ts)
    setIsLoaded(true)
  }, [webglSupported])

  useEffect(() => {
    if (!webglSupported) noteGl('none')
  }, [webglSupported])

  // Teleport links (/w/<worldId>, from NFC cards / QR codes): resolve once on boot.
  // Starts during the loading screen so the lookup overlaps asset loading.
  useEffect(() => {
    if (webglSupported) void teleportSystem.handleBootLink()
  }, [webglSupported])

  // World Index: sightings, visits, offline queue (from boot, so link arrivals count).
  useEffect(() => {
    if (webglSupported) startWorldIndex()
  }, [webglSupported])

  // Awe = experience (M3): levels, chapters, client-observed skills + distance.
  useEffect(() => {
    if (webglSupported) { startProgress(); startFirstlight() }
  }, [webglSupported])

  // Remember where the player is, and put them back there on reload.
  useEffect(() => {
    if (webglSupported) startLocationPersistence()
  }, [webglSupported])

  // Solidification wave: every client online celebrates each new gift.
  useEffect(() => {
    if (webglSupported) startWaveWatcher()
  }, [webglSupported])

  // Procedural sound (ambience follows the pool; wave, creation, discovery).
  useEffect(() => {
    if (webglSupported) startAudio()
  }, [webglSupported])

  // Living sky (Phase 05 / M4): solar tint, pool band, shooting stars.
  useEffect(() => {
    if (webglSupported) startSky()
  }, [webglSupported])

  // The rest of the game's code, fetched a few seconds after the scene is up (lib/lateCode.ts)
  useEffect(() => {
    if (isLoaded && webglSupported) return warmLateCode()
  }, [isLoaded, webglSupported])

  const handlePortalActivate = useCallback(() => {
    setShowDonationModal(true)
  }, [])

  const handleCloseDonation = useCallback(() => {
    setShowDonationModal(false)
  }, [])

  // ••• More → Give and the Wellkeeper inside Origin open the same giving sheet (Phase 11, Q8).
  useEffect(() => {
    window.addEventListener(OPEN_GIVE_EVENT, handlePortalActivate)
    return () => window.removeEventListener(OPEN_GIVE_EVENT, handlePortalActivate)
  }, [handlePortalActivate])

  return (
    <>
      {/* 3D Scene — only attempt when WebGL is available */}
      {webglSupported ? (
        <CanvasErrorBoundary 
          fallback={
            <FallbackScene 
              onReady={handleLoadComplete} 
              onDonate={handlePortalActivate} 
            />
          }
        >
          {!sceneHeld && <Scene onProgress={setLoadingProgress} />}
        </CanvasErrorBoundary>
      ) : (
        <FallbackScene
          onReady={handleLoadComplete}
          onDonate={handlePortalActivate}
        />
      )}

      {/* Loading screen — fades out when ready (only for 3D path) */}
      {webglSupported && !isLoaded && (
        <LoadingScreen
          progress={loadingProgress}
          onSceneUp={handleSceneUp}
          held={sceneHeld}
          onStart={startScene}
          onComplete={handleLoadComplete}
        />
      )}

      {/* HUD overlay — shows after loading */}
      {isLoaded && <HUD />}
      {isLoaded && <WorldTransition />}

      {/* Teleport link arrival / error notice */}
      {isLoaded && <TeleportToast />}

      {/* The required tutorial's step (Phase 11) */}
      {isLoaded && webglSupported && <TutorialCard />}
      {/* A guided first use of a making tool, following on from its teacher (Phase 11) */}
      {isLoaded && webglSupported && <GuideCard />}
      {/* Who Aweborn is, on a visitor's first screen */}
      {isLoaded && webglSupported && <AboutStrip />}

      {/* World Index (M) + first-visit card reveal */}
      {isLoaded && webglSupported && <WorldIndex />}
      {isLoaded && webglSupported && <Journey />}
      {isLoaded && webglSupported && <ProgressToast />}
            {isLoaded && webglSupported && (
        <>
          <CreatePanel />
          <PlannerPanel />
          <GamePanel />
          <MatchBar />
          <MakingOfPanel />
          <ManaTracker />
          <LibraryPanel />
          <HeldItemBar />
          <LifePanel />
          <MadeFromPanel />
          <ChatPanel />
          <PlayerActions />
          <PlantWorldPanel />
          <TouchDock />
          <MoreSheet />
        </>
      )}
      {isLoaded && webglSupported && <CardReveal />}

      {/* Photo mode (M6b): frame a world for its card */}
      {isLoaded && webglSupported && <PhotoMode />}

      {/* Play nearby (M7b): same world with phones in the room, no internet */}
      {isLoaded && webglSupported && <MeshPanelGate />}

      {/* Solidification wave: recognition line + golden flash */}
      {isLoaded && webglSupported && <WaveBanner />}

      {/* One screen steers (M9): another screen of this player took over */}
      {isLoaded && webglSupported && <SteerBanner />}

      {/* Research has its own switch (2026-12-31): asked once of players who were in it through the 18+ switch */}
      {isLoaded && webglSupported && <ResearchAsk />}

      {/* Tap a shooting star: what that mana paid for */}
      {isLoaded && webglSupported && <StarCaption />}

      {/* The Wellkeeper's sheet: talking to him inside Origin leads to the giving sheet below (Phase 11) */}
      {isLoaded && webglSupported && <WellkeeperSheet />}
      {/* A teacher's sheet: talking to one in Firstlight shows a tool and opens it (Phase 11, slice 4) */}
      {isLoaded && webglSupported && <TeacherSheet />}

      {/* Donation modal (with the late interface: not mounted before the scene, or it would ask for that code early) */}
      {isLoaded && (
        <DonationModal
          isOpen={showDonationModal}
          onClose={handleCloseDonation}
        />
      )}

      {/* Sync connection (universe/world rooms, presence, chat) + offline chip.
          Replaced the backtick dev panel on 2026-10-21. */}
      <SyncBridge />
    </>
  )
}
