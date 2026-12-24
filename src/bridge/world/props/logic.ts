import type { Vec } from "../layout";
import { SHIP_TIME_ZONE } from "../../timeZone";

/** Anything with a floor position: a THREE.Vector3 works as is. */
export type Spot = { x: number; z: number };

const NONE: Spot[] = [];
let filling: Spot[] = NONE;
const fill = (p: Spot) => {
  filling.push(p);
};

/**
 * Copies the crew positions into a reused array, without allocating, so the per-frame
 * checks below can walk them with a plain indexed loop.
 */
export function collectSpots(positions: Map<string, Spot>, out: Spot[]): Spot[] {
  out.length = 0;
  filling = out;
  positions.forEach(fill);
  filling = NONE;
  return out;
}

const shipHour = new Intl.DateTimeFormat("en-GB", { timeZone: SHIP_TIME_ZONE, hour: "numeric", hourCycle: "h23" });

/** Night on board follows the ship clock: 19:00 to 06:00. */
export function isNight(nowSec: number): boolean {
  const hour = Number(shipHour.format(new Date(nowSec * 1000)));
  return hour >= 19 || hour < 6;
}

/** How close someone must come before a door slides open, in metres. */
export const DOOR_REACH = 1.6;

/**
 * True when anyone is within DOOR_REACH of the door opening: the door point, stretched
 * `halfWidth` either way along the wall (`axis`), so a wide opening reacts along its length.
 */
export function doorOpen(door: Vec, positions: ArrayLike<Spot>, axis: "x" | "z", halfWidth = 0): boolean {
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    let along = axis === "x" ? p.x - door[0] : p.z - door[1];
    const across = axis === "x" ? p.z - door[1] : p.x - door[0];
    along = Math.max(0, Math.abs(along) - halfWidth);
    if (along * along + across * across < DOOR_REACH * DOOR_REACH) return true;
  }
  return false;
}

export function nearAny(x: number, z: number, positions: ArrayLike<Spot>, radius: number): boolean {
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz < radius * radius) return true;
  }
  return false;
}

export function loopLength(loop: Vec[]): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return sum;
}

/**
 * The point `distance` metres along a closed loop (wrapping both ways), written into `out`
 * with the heading of its leg (yaw: 0 looks toward +z, PI/2 toward +x).
 */
export function pointOnLoop(loop: Vec[], distance: number, out: { x: number; z: number; heading: number }): void {
  const total = loopLength(loop);
  let d = ((distance % total) + total) % total;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= len || i === loop.length - 1) {
      const k = len > 0 ? Math.min(1, d / len) : 0;
      out.x = a[0] + (b[0] - a[0]) * k;
      out.z = a[1] + (b[1] - a[1]) * k;
      out.heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
      return;
    }
    d -= len;
  }
}

/** Someone this close to a chair is sitting in it. */
const SEATED = 0.35;
/** Someone this close is walking up to it, and the chair turns to meet them. */
const GREET = 1.4;

/**
 * Where a console's swivel chair points: at the console when someone sits in it, toward the
 * nearest person walking up, otherwise its own resting angle.
 */
export function chairYaw(pos: Vec, facing: number, rest: number, positions: ArrayLike<Spot>): number {
  let best = GREET * GREET;
  let dx = 0;
  let dz = 0;
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const x = p.x - pos[0];
    const z = p.z - pos[1];
    const d = x * x + z * z;
    if (d < SEATED * SEATED) return facing;
    if (d < best) {
      best = d;
      dx = x;
      dz = z;
    }
  }
  return dx === 0 && dz === 0 ? rest : Math.atan2(dx, dz);
}

/** A planet or nebula drifts past once per period. */
export const FLYBY_PERIOD = 210;
/** How long it takes to cross, in seconds. */
export const FLYBY_CROSSING = 80;

export type Flyby = { kind: "planet" | "nebula"; progress: number; variant: number; side: 1 | -1 };

function hash(n: number): number {
  let h = 2166136261 ^ n;
  h = Math.imul(h ^ (h >>> 13), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * What drifts past the ship at this moment, from the clock alone so every device shows the
 * same sky: null between passes, else the kind, how far across it is (0 to 1), a look variant
 * and which side of the ship it passes.
 */
export function flyby(nowSec: number): Flyby | null {
  const index = Math.floor(nowSec / FLYBY_PERIOD);
  const into = nowSec - index * FLYBY_PERIOD;
  const h = hash(index);
  const delay = (h % 1000) / 1000 * (FLYBY_PERIOD - FLYBY_CROSSING);
  const t = (into - delay) / FLYBY_CROSSING;
  if (t < 0 || t > 1) return null;
  return {
    kind: (h >>> 10) % 5 < 3 ? "planet" : "nebula",
    progress: t,
    variant: (h >>> 14) % 3,
    side: (h >>> 18) % 2 ? 1 : -1,
  };
}

/** Seconds the shuttle takes to leave the bay, and to come back and land. */
export const SHUTTLE_FLIGHT_S = 4;
/** How high it lifts before it slides out over the bay wall, in metres. */
export const SHUTTLE_LIFT = 1.6;
/** How far it flies out before it is gone. */
const SHUTTLE_OUT = 28;

/**
 * Flight progress, 0 parked to 1 away, one frame on: it moves toward the wanted end at a
 * steady pace, so a mission that ends mid take-off turns round from where the shuttle is.
 */
export function shuttleProgress(progress: number, away: boolean, dt: number): number {
  const step = dt / SHUTTLE_FLIGHT_S;
  return away ? Math.min(1, progress + step) : Math.max(0, progress - step);
}

export type ShuttlePose = { y: number; forward: number; tilt: number; scale: number };

const ease = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/**
 * Where the shuttle is at a flight progress: it lifts (nose up a little), slides forward out
 * of the bay, gathering speed, and shrinks away in the last second. Landing plays it backwards.
 */
export function shuttlePose(progress: number, out: ShuttlePose = { y: 0, forward: 0, tilt: 0, scale: 1 }): ShuttlePose {
  const t = Math.min(1, Math.max(0, progress)) * SHUTTLE_FLIGHT_S;
  const lift = ease(t / 1.5);
  const glide = Math.max(0, (t - 1.2) / (SHUTTLE_FLIGHT_S - 1.2));
  out.y = SHUTTLE_LIFT * lift;
  out.tilt = 0.12 * lift;
  out.forward = SHUTTLE_OUT * glide * glide;
  out.scale = 1 - ease(t - (SHUTTLE_FLIGHT_S - 1));
  return out;
}
