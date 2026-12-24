import { Component, type ReactNode } from 'react'

/**
 * A part of the page or the scene that the rest can live without. If drawing it fails (its
 * code or its texture couldn't be fetched, or it threw), it is left out and the failure is
 * logged, instead of the error climbing to the top and taking the whole game down with it.
 * Works for DOM and for things inside the 3D canvas alike.
 */
export class Quiet extends Component<{ what: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(err: unknown) {
    console.warn(`[quiet] ${this.props.what} could not be shown; the game goes on without it:`, err)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
