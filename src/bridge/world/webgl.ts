/** True when this browser can create a WebGL context. Safe to call from the main bundle: it pulls in no 3D code. */
export function canUseWebGL(): boolean {
  try {
    if (typeof document === "undefined") return false;
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * Handler for the canvas `webglcontextlost` event. Reports the loss only while the world is
 * still mounted: React Three Fiber forces a context loss itself after a normal unmount, and
 * that one must not switch the bridge to the 2D deck.
 */
export function onContextLoss(isMounted: () => boolean, onLost: () => void): (event: Event) => void {
  return (event) => {
    event.preventDefault();
    if (isMounted()) onLost();
  };
}
