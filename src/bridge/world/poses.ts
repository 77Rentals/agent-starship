import type { CrewGoal } from "./crew";
import type { Vec } from "./layout";

/* Timing for the crew's little loops. Pure, so the shared clock gives every figure the same beat. */

export type Pose = CrewGoal["pose"];

export function postureOf(pose: Pose): "seated" | "lying" | "standing" {
  if (pose === "sit" || pose === "sofa" || pose === "chess" || pose === "reading") return "seated";
  if (pose === "nap") return "lying";
  return "standing";
}

/** The way a figure faces once settled: a napper turns their back to the pillow, then lies back. */
export function restYaw(pose: Pose, facing: number): number {
  return pose === "nap" ? facing + Math.PI : facing;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/** Seconds between chess moves. The two sides take turns. */
export const CHESS_BEAT = 6;

export type ChessMove = { side: 0 | 1; piece: number; k: number };

const sideAt = (beat: number) => (((beat % 2) + 2) % 2) as 0 | 1;

/**
 * The holo-chess move at time t: which side moves (0 starts on the table's local -z half),
 * which of the twelve pieces (six a side) and how far it has glided out and back (0..1).
 * Pass `out` to reuse an object every frame.
 */
export function chessMove(t: number, out: ChessMove = { side: 0, piece: 0, k: 0 }): ChessMove {
  const beat = Math.floor(t / CHESS_BEAT);
  const u = t - beat * CHESS_BEAT;
  out.side = sideAt(beat);
  out.piece = out.side * 6 + ((Math.floor(beat / 2) % 6) + 6) % 6;
  out.k = Math.sin(clamp01((u - 0.6) / 1.6) * Math.PI);
  return out;
}

/** How far a player's hand reaches over the board (0..1): only on their side's beat. */
export function chessReach(t: number, side: 0 | 1): number {
  const beat = Math.floor(t / CHESS_BEAT);
  if (sideAt(beat) !== side) return 0;
  return Math.sin(clamp01((t - beat * CHESS_BEAT) / 2.8) * Math.PI);
}

/** The side of the chess table a seat is on, from the table's centre and facing. */
export function chessSide(seat: Vec, table: Vec, tableFacing: number): 0 | 1 {
  const lz = (seat[0] - table[0]) * Math.sin(tableFacing) + (seat[1] - table[1]) * Math.cos(tableFacing);
  return lz < 0 ? 0 : 1;
}

/** Seconds each chat partner talks before the other answers. */
export const CHAT_TURN = 2.6;

/** Whether `me` is the one talking; partners agree because both read the same clock. */
export function chatSpeaking(t: number, me: string, partner: string | undefined): boolean {
  const turn = Math.floor(t / CHAT_TURN) % 2;
  const first = !partner || me < partner;
  return (turn === 0) === first;
}

/** Mug to mouth (0..1): a short lift every six or seven seconds. */
export function sip(t: number, seed: number): number {
  return Math.pow(Math.max(0, Math.sin(t * 0.95 + seed)), 8);
}

/** How long the replicator glows for one drink, in seconds. */
export const REPLICATOR_GLOW_S = 2.4;

export type ReplicatorStep = { glow: boolean; reach: number; cup: boolean };

/** Seconds since arriving at the replicator: the alcove glows, the hand reaches in, a cup appears. */
export function replicatorStep(since: number, out: ReplicatorStep = { glow: false, reach: 0, cup: false }): ReplicatorStep {
  out.reach = since >= 0.6 && since <= 2.2 ? Math.sin(((since - 0.6) / 1.6) * Math.PI) : 0;
  out.glow = since >= 0 && since < REPLICATOR_GLOW_S;
  out.cup = since >= 1.7;
  return out;
}

/** Activities a fetched cup comes along to; for the rest the figure puts it away. */
export function keepsCup(pose: Pose): boolean {
  return pose === "sofa" || pose === "chat" || pose === "replicator";
}

/** A nine second stretch: arms rise, the body bends one way then the other, arms come down, a rest. */
export function stretchPose(t: number, seed: number, out = { up: 0, bend: 0 }): { up: number; bend: number } {
  const u = (((t + seed) % 9) + 9) % 9;
  let up = 0;
  if (u < 1) up = smoothstep(u);
  else if (u < 6) up = 1;
  else if (u < 7) up = 1 - smoothstep(u - 6);
  out.up = up;
  out.bend = u >= 1 && u < 6 ? up * Math.sin(((u - 1) / 5) * Math.PI * 2) : 0;
  return out;
}

/**
 * Which hand (+1 the figure's +x side, -1 its -x side) faces the camera for a figure facing
 * `facing`. The camera always looks from the west of south (World's AZIMUTH, -0.55 wide and
 * -1.15 tall), so a prop held out on this side shows.
 */
export function propSide(facing: number, azimuth = -0.55): 1 | -1 {
  const localX = Math.sin(azimuth) * Math.cos(facing) - Math.cos(azimuth) * Math.sin(facing);
  return localX >= 0 ? 1 : -1;
}

/** How long a finished station's fist pump lasts at the console before the figure leaves, in seconds. */
export const CHEER_S = 0.8;

/**
 * The fist pump `since` seconds after a finish: how far the arm is up (0..1) and the pumps on
 * top of it (0..1, two quick ones).
 */
export function fistPump(since: number, out = { raise: 0, pump: 0 }): { raise: number; pump: number } {
  if (since < 0 || since >= CHEER_S) {
    out.raise = 0;
    out.pump = 0;
    return out;
  }
  out.raise = smoothstep(since / 0.15) * (1 - smoothstep((since - 0.6) / 0.2));
  out.pump = out.raise * Math.abs(Math.sin(((since - 0.15) / 0.45) * Math.PI * 2));
  return out;
}

/** A waiting figure waves at the camera (0..1): about two seconds out of every seven. */
export function waveAt(t: number, seed: number): number {
  const u = (((t + seed * 2.3) % 7) + 7) % 7;
  if (u >= 2.2) return 0;
  return smoothstep(u / 0.35) * (1 - smoothstep((u - 1.85) / 0.35));
}
