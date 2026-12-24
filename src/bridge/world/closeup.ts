import type { Console, Room } from "./layout";
import { TOY_SCALE } from "./dimensions";
import { WALL_H, openings, type Opening } from "./props/plan";

/*
 * The close-up look: room signs that fade in as the camera comes closer, and crew bubbles
 * that grow a little with it. Everything is driven by the zoom ratio, the camera zoom over the
 * whole-ship fitted zoom (1 at the start view, 5 at the closest).
 */

/** Written by the camera rig whenever it refits (0 until then); read by the signs and bubbles each frame. */
export type ZoomView = { fit: number };

export const createZoomView = (): ZoomView => ({ fit: 0 });

export const zoomRatio = (zoom: number, view: ZoomView): number => (view.fit > 0 ? zoom / view.fit : 1);

const ramp = (x: number, from: number, to: number): number =>
  Number.isFinite(x) ? Math.min(1, Math.max(0, (x - from) / (to - from))) : 0;

/** Signs are hidden up to 1.4x, fully shown from 1.8x. */
export const signOpacity = (ratio: number): number => ramp(ratio, 1.4, 1.8);

/** Bubble size at the start view, as a share of the close-up size (reached at 2x). */
export const BUBBLE_MIN = 0.8;

export const bubbleScale = (ratio: number): number => BUBBLE_MIN + (1 - BUBBLE_MIN) * ramp(ratio, 1, 2);

/**
 * How far above a seated figure's head centre the bubble's bottom edge sits, in CSS pixels
 * (zoom is pixels per metre): the head with its hair or cap, plus a few pixels of air.
 */
const HEAD_CLEAR_M = 0.34 * TOY_SCALE;
const BUBBLE_AIR_PX = 3;
export const bubbleGap = (zoom: number): number => HEAD_CLEAR_M * zoom + BUBBLE_AIR_PX;

/** A console's bubble slot: its row (0 low, 1 high) and the axis its room's consoles line up on. */
export type BubbleSlot = { row: number; axis: "x" | "z" };

/** Two rooms' console lines this close across count as one line. */
const LINE_TOLERANCE_M = 0.5;

/**
 * Consoles in order along their line alternate between the low and the high row, so neighbours'
 * bubbles never share a row (bridge.css, .crew-tag, works out the lift). Each room's consoles
 * make a line along the axis they spread on; rooms whose lines run on together (Operations and
 * the Ops center share the north wall's line) alternate as one line, so the last desk of one
 * room and the first of the next never share a row either.
 */
export function bubbleRows(consoles: Record<string, Pick<Console, "room" | "pos">>): Record<string, BubbleSlot> {
  const byRoom = new Map<string, string[]>();
  for (const [key, c] of Object.entries(consoles)) byRoom.set(c.room, [...(byRoom.get(c.room) ?? []), key]);
  // Each room's line: its axis and where it sits across that axis.
  const lines: { axis: 0 | 1; across: number; keys: string[] }[] = [];
  byRoom.forEach((keys) => {
    const spread = (i: 0 | 1) => {
      const v = keys.map((k) => consoles[k].pos[i]);
      return Math.max(...v) - Math.min(...v);
    };
    const axis: 0 | 1 = spread(0) >= spread(1) ? 0 : 1;
    const other = axis === 0 ? 1 : 0;
    const across = keys.reduce((sum, k) => sum + consoles[k].pos[other], 0) / keys.length;
    const shared = keys.length > 1 ? lines.find((l) => l.axis === axis && l.keys.length > 1 && Math.abs(l.across - across) < LINE_TOLERANCE_M) : undefined;
    if (shared) shared.keys.push(...keys);
    else lines.push({ axis, across, keys: [...keys] });
  });
  const out: Record<string, BubbleSlot> = {};
  for (const { axis, keys } of lines) {
    keys
      .sort((a, b) => consoles[a].pos[axis] - consoles[b].pos[axis])
      .forEach((k, n) => (out[k] = { row: n % 2, axis: axis === 0 ? "x" : "z" }));
  }
  return out;
}

/**
 * Consoles in a line stand about this far apart (layout.ts), the Ops center's eight exactly.
 * A line may run tighter, down to CONSOLE_PITCH_M x BUBBLE_ROW_SHARE, before row neighbours'
 * widest bubbles would touch.
 */
export const CONSOLE_PITCH_M = 2;
export const BUBBLE_ROW_SHARE = 0.85;

type Axes = { x: number; z: number };

/** One line of consoles on screen, in CSS pixels (see bubbleSpacingInto). */
export type BubbleSpan = { run: number; rise: number; max: number | null };

/**
 * On-screen spacing of a line of consoles along `axis`, in CSS pixels, for a camera whose own
 * right and up axes point along `right` and `up` in the world, written into `out`:
 * - `run` and `rise`, how far each console sits right of and above the one before it. Rows only
 *   need lifting when the rise is less than a bubble's height.
 * - `max`, the widest a status bubble may be to fit between its row neighbours (two consoles
 *   along), see bubbleLimit. Null for a broken zoom.
 */
export function bubbleSpacingInto(out: BubbleSpan, zoom: number, right: Axes, up: Axes, axis: "x" | "z"): BubbleSpan {
  if (!(zoom > 0)) {
    out.run = 0;
    out.rise = 0;
    out.max = null;
    return out;
  }
  const px = CONSOLE_PITCH_M * zoom;
  const run = px * Math.abs(right[axis]);
  out.run = Math.round(run);
  out.rise = Math.round(px * Math.abs(up[axis]));
  out.max = Math.round(2 * run * BUBBLE_ROW_SHARE);
  return out;
}

/** bubbleSpacingInto with a fresh result. */
export const bubbleSpacing = (zoom: number, right: Axes, up: Axes, axis: "x" | "z"): BubbleSpan =>
  bubbleSpacingInto({ run: 0, rise: 0, max: null }, zoom, right, up, axis);

/** From this much room on (in the bubble's own em) a status line is not limited: it shows in full. */
const BUBBLE_OPEN_EM = 14;

/**
 * The widest a status bubble may be on one line of consoles, in CSS pixels, for a bubble font of
 * `em` pixels. Its own room is between its row neighbours (`max`, never under 3em). It is free
 * when the bubbles are a row apart on screen anyway: each console a row above the last, or (a
 * line seen almost end on) row 1 lifted over the low row, whose bubbles sit two consoles' rise
 * apart. The same cases lift the rows in bridge.css (.crew-tag).
 */
export function bubbleLimit({ run, rise, max }: BubbleSpan, em: number): number {
  const row = 2 * em + 2;
  if (max === null || rise > row || (3 * run < 8.5 * em && 2 * rise > row)) return Infinity;
  return max >= BUBBLE_OPEN_EM * em ? Infinity : Math.max(3 * em, max);
}

/** The slack a line must have before its bubbles take a longer form. */
export const BUBBLE_MARGIN_PX = 3;

/**
 * bubbleLimit with the line judged a little tighter than it is. A bubble grows only into this,
 * so a camera drifting around a limit does not flip it between forms.
 */
export function bubbleGrowLimit({ run, rise, max }: BubbleSpan, em: number): number {
  const m = BUBBLE_MARGIN_PX;
  return bubbleLimit({ run: run + m, rise: rise - m, max: max === null ? null : max - 2 * m }, em);
}

/** What a status bubble shows: the whole line, one word, or three busy dots. */
export type BubbleForm = "full" | "word" | "dots";

type Widths = { full: number; word: number };

const longestFit = (widths: Widths, limit: number): BubbleForm =>
  widths.full <= limit ? "full" : widths.word <= limit ? "word" : "dots";

const FORM_LENGTH: Record<BubbleForm, number> = { dots: 0, word: 1, full: 2 };

/**
 * The form to show next: a longer one only when it fits `grow`, the current one while it fits
 * `hold`, else the longest that does. Widths and limits in CSS pixels.
 */
export function bubbleForm(current: BubbleForm, widths: Widths, hold: number, grow: number): BubbleForm {
  const bigger = longestFit(widths, grow);
  if (FORM_LENGTH[bigger] > FORM_LENGTH[current]) return bigger;
  if (current === "dots" || widths[current] <= hold) return current;
  return longestFit(widths, hold);
}

/** The bubbles' font size and each line's two limits, written by BubbleSizing and read by the crew. */
export type BubbleRoom = { em: number; x: { hold: number; grow: number }; z: { hold: number; grow: number } };

export const createBubbleRoom = (): BubbleRoom => ({ em: 0, x: { hold: 0, grow: 0 }, z: { hold: 0, grow: 0 } });

/** Sign size at scale 1: panel height in metres, and the cap height of its letters. */
export const SIGN_H = 0.5;
const SIGN_CAP_M = 0.17;
/** Letters at least this tall on screen (CSS pixels) while the sign still fits its room. */
const SIGN_CAP_PX = 10;
export const SIGN_MAX_SCALE = 1.6;

/** Far away a sign grows so its name stays readable; up close it keeps its own size. */
export const signScale = (zoom: number): number =>
  zoom > 0 ? Math.min(SIGN_MAX_SCALE, Math.max(1, SIGN_CAP_PX / (zoom * SIGN_CAP_M))) : SIGN_MAX_SCALE;

/** How far the sign's centre sits past the edge of the door opening, along the wall. */
const SIGN_PAST_DOOR = 1.05;
/** Wall needed beside the opening for a sign on that side, in metres. */
const SIGN_ROOM = 1.25;

/**
 * Where a door's sign goes along its wall: beside the opening, off the room's corner, on the
 * side farther from the other doors (so signs of rooms facing each other across the corridor
 * spread apart), or the longer side if neither has room. Also keeps the corridor's wall panels clear.
 */
export function signAlong(o: Opening, doors: Opening[] = openings()): number {
  const r = o.room;
  const c = o.axis === "x" ? o.centre[0] : o.centre[1];
  const lo = o.axis === "x" ? r.x : r.z;
  const hi = o.axis === "x" ? r.x + r.w : r.z + r.d;
  const sides = [
    { s: -1, room: c - o.half - lo },
    { s: 1, room: hi - (c + o.half) },
  ].map((d) => {
    const along = c + d.s * (o.half + Math.min(SIGN_PAST_DOOR, d.room / 2));
    const [x, z] = o.axis === "x" ? [along, o.centre[1]] : [o.centre[0], along];
    const clear = Math.min(
      ...doors.filter((other) => other.room.key !== r.key).map((other) => Math.hypot(other.centre[0] - x, other.centre[1] - z)),
    );
    return { ...d, along, clear };
  });
  const fits = sides.filter((d) => d.room > SIGN_ROOM);
  if (fits.length === 0) return sides.reduce((a, b) => (b.room > a.room ? b : a)).along;
  return fits.reduce((a, b) => (b.clear > a.clear ? b : a)).along;
}

/** Sign bottom: just over the wall top and the door posts' lit caps. */
const SIGN_BOTTOM = WALL_H + 0.16;

/**
 * One sign per room, standing on top of the door wall beside the opening. `pos` is the
 * middle of the sign's bottom edge; the sign turns to face the camera.
 */
export function signPlacement(room: Room): { pos: [number, number, number] } {
  const doors = openings();
  const o = doors.find((d) => d.room.key === room.key);
  if (!o) return { pos: [room.x + room.w / 2, SIGN_BOTTOM, room.z + room.d / 2] };
  const along = signAlong(o, doors);
  return { pos: o.axis === "x" ? [along, SIGN_BOTTOM, o.centre[1]] : [o.centre[0], SIGN_BOTTOM, along] };
}
