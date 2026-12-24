import type { Vec } from "./layout";

/** Yaw from `a` toward `b` in the layout convention: 0 looks toward +z, PI/2 toward +x. */
export function headingOf(a: Vec, b: Vec): number {
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

/**
 * Walks `dist` metres from `pos` through the remaining waypoints of `path`.
 * Returns the new position, the waypoints still ahead and the heading of the
 * last segment walked (NaN when nothing was walked, so callers keep their own).
 */
export function stepAlong(path: Vec[], pos: Vec, dist: number): { pos: Vec; path: Vec[]; heading: number } {
  let here: Vec = [pos[0], pos[1]];
  let left = dist;
  let heading = NaN;
  let i = 0;
  while (i < path.length) {
    const next = path[i];
    const gap = Math.hypot(next[0] - here[0], next[1] - here[1]);
    if (gap < 1e-9) {
      i++;
      continue;
    }
    heading = headingOf(here, next);
    if (left >= gap) {
      left -= gap;
      here = [next[0], next[1]];
      i++;
      continue;
    }
    const t = left / gap;
    here = [here[0] + (next[0] - here[0]) * t, here[1] + (next[1] - here[1]) * t];
    break;
  }
  return { pos: here, path: path.slice(i), heading };
}

/** Shortest signed turn from angle `a` to angle `b`, in (-PI, PI]. */
export function turnTo(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Shared record of the latest group of walkers to set off. */
export type Departures = { stamp: number; count: number };

/** Walkers that set off within this many milliseconds of each other count as one group. */
const GROUP_MS = 50;

/**
 * Seconds a walker should wait before setting off, so a group leaving together
 * files through doors one by one instead of moving as a clump.
 */
export function departureDelay(dep: Departures, nowMs: number, gap = 0.35): number {
  if (nowMs - dep.stamp > GROUP_MS) {
    dep.stamp = nowMs;
    dep.count = 0;
  }
  return dep.count++ * gap;
}
