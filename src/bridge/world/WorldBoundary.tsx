import { Component, type ReactNode } from "react";

type Props = { fallback: ReactNode; onError?: (error: unknown) => void; children: ReactNode };

/**
 * Wrap the lazy World in this (outside Suspense or around it). If the 3D scene fails to
 * load, cannot create a WebGL context or loses it, the fallback (the 2D deck) renders.
 * It imports no 3D code, so it is safe in the bridge entry bundle.
 */
export class WorldBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.(error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
