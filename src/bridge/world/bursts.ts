/** How many sparkle bursts can play at once. */
export const MAX_BURSTS = 4;

/** Bursts waiting to play or playing: a small ring of slots, written by the crew, read by Sparkles. */
export type SparkBursts = { x: Float32Array; z: Float32Array; start: Float64Array; next: number };

export const createBursts = (): SparkBursts => ({
  x: new Float32Array(MAX_BURSTS),
  z: new Float32Array(MAX_BURSTS),
  start: new Float64Array(MAX_BURSTS).fill(-Infinity),
  next: 0,
});

/** Starts a burst at a floor position (performance.now ms). */
export function fireBurst(b: SparkBursts, x: number, z: number, now: number): void {
  const i = b.next;
  b.next = (i + 1) % MAX_BURSTS;
  b.x[i] = x;
  b.z[i] = z;
  b.start[i] = now;
}
