/** Axis-aligned box in world metres (y up). */
export type Box = { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };

/**
 * Screen offsets of a world point for an orthographic camera at this azimuth and elevation
 * looking at `center` (three's lookAt convention: right = up x back, then up = back x right).
 */
export function project(
  p: readonly [number, number, number],
  center: readonly [number, number, number],
  azimuth: number,
  elevation: number,
): { right: number; up: number } {
  const sa = Math.sin(azimuth);
  const ca = Math.cos(azimuth);
  const se = Math.sin(elevation);
  const ce = Math.cos(elevation);
  const dx = p[0] - center[0];
  const dy = p[1] - center[1];
  const dz = p[2] - center[2];
  return { right: dx * ca - dz * sa, up: -dx * sa * se + dy * ce - dz * ca * se };
}

/**
 * Orthographic zoom (pixels per metre) that keeps the whole box inside a width x height
 * canvas centred on `center`, for every listed azimuth, leaving `margin` of the frame free.
 */
export function fitZoom(
  width: number,
  height: number,
  box: Box,
  center: readonly [number, number, number],
  azimuths: number[],
  elevation: number,
  margin = 0.08,
): number {
  let halfR = 0;
  let halfU = 0;
  for (const a of azimuths) {
    for (const x of [box.minX, box.maxX]) {
      for (const y of [box.minY, box.maxY]) {
        for (const z of [box.minZ, box.maxZ]) {
          const s = project([x, y, z], center, a, elevation);
          halfR = Math.max(halfR, Math.abs(s.right));
          halfU = Math.max(halfU, Math.abs(s.up));
        }
      }
    }
  }
  if (halfR === 0 || halfU === 0 || width <= 0 || height <= 0) return 1;
  return (1 - margin) * Math.min(width / (2 * halfR), height / (2 * halfU));
}

/** Evenly spaced azimuths for a full turn, so a film mode orbit never crops the ship. */
export const FULL_TURN = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2);

/** How much closer than the whole-ship fit a focused station is shown. */
export const FOCUS_ZOOM = 2.4;

/** The wheel and pinch zoom range around the fitted zoom: in to 5x, out to 0.6x. */
export function zoomLimits(fit: number): { min: number; max: number } {
  return { min: fit * 0.6, max: fit * 5 };
}
