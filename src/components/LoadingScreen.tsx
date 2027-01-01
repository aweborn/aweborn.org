import { useCallback, useEffect, useRef, useState } from 'react'
import { ABOUT_LINE } from '../lib/about'
import { welcomeAnswered, welcomeWanted } from '../lib/welcome'
import updates from '../lib/updates.json'

interface LoadingScreenProps {
  progress: number
  /** The scene is drawn (progress reached 100): once, whether or not the welcome then waits. */
  onSceneUp?: () => void
  /**
   * The scene has not been started (a device with no graphics chip: lib/welcome.ts). The welcome is
   * up at once, over the plain backdrop; answering it calls `onStart`, and the bar sweeps until the
   * scene is drawn.
   */
  held?: boolean
  onStart?: () => void
  onComplete: () => void
}

/** Fade-out length; matches `.loading-screen` transition in index.css. */
const FADE_MS = 300
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The newest lines of lib/updates.json: the same block, classes and place as in index.html's boot splash. */
function WhatsNew() {
  return (
    <section className="whats-new" aria-label="What's new">
      <h2>What's new</h2>
      <ul>
        {updates.slice(0, 3).map((u) => {
          const [, m, d] = u.date.split('-').map(Number)
          return <li key={u.date + u.text}><time dateTime={u.date}>{MONTHS[m - 1]} {d}</time><span>{u.text}</span></li>
        })}
      </ul>
    </section>
  )
}

/**
 * Splash while the 3D scene starts. The bar is no longer a fake percentage
 * (2026-10-22): there's nothing to measure once the JS has loaded, only
 * "the first frame is drawn". So it sweeps (indeterminate) until the Scene
 * reports 100, then the splash fades out at once (was +600 ms hold +800 ms fade).
 *
 * The welcome (2027-01-01, lib/welcome.ts): for a first visit, and on a device with no graphics
 * chip, it does not fade by itself. It turns see-through over the drawn scene, the bar gives way
 * to Play and Give, and the first touch, click or key anywhere goes into the game.
 */
export function LoadingScreen({ progress, onSceneUp, onComplete, held = false, onStart }: LoadingScreenProps) {
  const [loaded, setLoaded] = useState(false)
  const [ready, setReady] = useState(held)
  const answered = useRef(false)
  const sceneUp = useRef(false)

  const enter = useCallback(() => {
    welcomeAnswered()
    answered.current = true
    if (held && !sceneUp.current) {
      // Nothing is drawn yet: back to the bar while the scene starts, then it fades as for anyone else
      setReady(false)
      onStart?.()
      return
    }
    setLoaded(true)
    window.setTimeout(onComplete, FADE_MS)
  }, [onComplete, held, onStart])

  useEffect(() => {
    if (progress < 100 || sceneUp.current) return
    sceneUp.current = true
    onSceneUp?.()
    if (welcomeWanted && !answered.current) setReady(true)
    else {
      setLoaded(true)
      const timer = setTimeout(onComplete, FADE_MS)
      return () => clearTimeout(timer)
    }
  }, [progress, onSceneUp, onComplete])

  // Waiting on the welcome: any touch, click or key is Play. A link or button keeps its own meaning,
  // and keys that only move focus or belong to the browser are left alone.
  useEffect(() => {
    if (!ready || loaded) return
    const onPointer = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.('a, button')) return
      enter()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes(e.key)) return
      if ((e.key === 'Enter' || e.key === ' ') && (e.target as Element | null)?.closest?.('a, button')) return
      enter()
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [ready, loaded, enter])

  return (
    <div className={`loading-screen ${loaded ? 'loaded' : ''} ${ready ? 'is-welcome' : ''}`}>
      {/* Floating background particles */}
      {!ready && (
        <div className="loading-particles">
          {Array.from({ length: 20 }).map((_, i) => (
            <div
              key={i}
              className="loading-particle"
              style={{
                left: `${Math.random() * 100}%`,
                top: `${40 + Math.random() * 40}%`,
                animationDelay: `${Math.random() * 4}s`,
                animationDuration: `${3 + Math.random() * 3}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* Logo */}
      <div className="loading-logo">aweborn</div>
      <div className="loading-subtitle">{ready ? (held ? 'Step into the cosmos' : 'The cosmos is ready') : 'Entering the cosmos'}</div>

      {/* Progress bar: sweeps until the scene is drawn. The welcome's two buttons take its place. */}
      {ready ? (
        <div className="welcome-actions">
          <button type="button" id="welcome-play" className="welcome-play" onClick={enter} autoFocus>Play</button>
          <a id="welcome-give" className="welcome-give" href="/giving.html">Give</a>
        </div>
      ) : (
        <div className="loading-bar-container" role="progressbar" aria-label="Loading">
          <div className={`loading-bar${progress >= 100 ? ' is-done' : ''}`} />
        </div>
      )}
      {ready && <p className="welcome-hint"><span className="welcome-hint__touch">Touch anywhere to play.</span><span className="welcome-hint__keys">Click anywhere or press a key to play.</span></p>}

      <WhatsNew />

      {/* The pages about Aweborn: the same links, in the same place, as the boot splash in index.html */}
      <nav className="loading-links" aria-label="About Aweborn">
        <a href="/about.html" id="loading-about-link">About</a>
        <a href="/programs.html" id="loading-programs-link">What we do</a>
        <a href="/giving.html" id="loading-giving-link">Giving</a>
        <a href="/contact.html" id="loading-contact-link">Contact</a>
      </nav>

      {/* Who Aweborn is: the same line, in the same place, as the boot splash in index.html */}
      <p id="loading-about" className="loading-about">{ABOUT_LINE}</p>
    </div>
  )
}
