import * as THREE from "three";
import {
  ACTIVITY_SPOTS,
  CONSOLES,
  CORRIDOR,
  CORRIDOR_HALF_WIDTH,
  LOUNGE_SPOTS,
  ROOMS,
  SHUTTLE_SPOTS,
  roomAt,
  type Room,
  type RoomKey,
  type Vec,
} from "../layout";
import { ROOM_EXTENT } from "../dimensions";

/** Shapes and lines derived from the layout, shared by the ship and its props. */

export const WALL_H = 0.6;
export const WALL_T = 0.14;

export const roomOf = (key: RoomKey): Room => ROOMS.find((r) => r.key === key) as Room;

export const SPINE_X0 = CORRIDOR[0][0];
export const SPINE_X1 = CORRIDOR[CORRIDOR.length - 1][0];
export const CORRIDOR_HALF = CORRIDOR_HALF_WIDTH;
export const besideSpine = (r: Room) => r.x < SPINE_X1 && r.x + r.w > SPINE_X0 && (r.z >= 0 || r.z + r.d <= 0);

/** Rooms whose far end is rounded into a bow (the bridge). */
export const isBow = (r: Room) => r.key === "bridge";

export const { minX: SHIP_MIN_X, maxX: SHIP_MAX_X, minZ: SHIP_MIN_Z, maxZ: SHIP_MAX_Z } = ROOM_EXTENT;

export function roundedRect(x: number, y: number, w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A room outline in plan (shape x = world x, shape y = world z). The bridge gets a round bow. */
export function roomShape(r: Room, inset = 0): THREE.Shape {
  if (!isBow(r)) return roundedRect(r.x + inset, r.z + inset, r.w - inset * 2, r.d - inset * 2, 0.15);
  const radius = r.d / 2 - inset;
  const cx = r.x + r.w - r.d / 2;
  const cz = r.z + r.d / 2;
  const s = new THREE.Shape();
  s.moveTo(r.x + inset, cz - radius);
  s.lineTo(cx, cz - radius);
  s.absarc(cx, cz, radius, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(r.x + inset, cz + radius);
  s.lineTo(r.x + inset, cz - radius);
  return s;
}

function targetsIn(key: RoomKey): Vec[] {
  const all: Vec[] = [
    ...Object.values(CONSOLES).map((c) => c.pos),
    ...LOUNGE_SPOTS,
    ...ACTIVITY_SPOTS.map((a) => a.pos),
    ...SHUTTLE_SPOTS,
  ];
  return all.filter((p) => roomAt(p) === key);
}

export type Side = "n" | "s" | "w" | "e";

/** The wall a room's door is in: the edge nearest the door point. */
export function doorSide(r: Room): Side {
  const d: Record<Side, number> = {
    n: Math.abs(r.door[1] - r.z),
    s: Math.abs(r.door[1] - (r.z + r.d)),
    w: Math.abs(r.door[0] - r.x),
    e: Math.abs(r.door[0] - (r.x + r.w)),
  };
  return (Object.keys(d) as Side[]).reduce((a, b) => (d[b] < d[a] ? b : a));
}

/** Opening in the door wall wide enough for every straight walk from the door to a spot in the room. */
export function doorGap(r: Room, side: Side = doorSide(r)): [number, number] {
  const horizontal = side === "n" || side === "s";
  const line = side === "n" ? r.z + WALL_T : side === "s" ? r.z + r.d - WALL_T : side === "w" ? r.x + WALL_T : r.x + r.w - WALL_T;
  const a = horizontal ? 1 : 0;
  const b = horizontal ? 0 : 1;
  let lo = r.door[b] - 0.7;
  let hi = r.door[b] + 0.7;
  for (const t of targetsIn(r.key)) {
    const span = t[a] - r.door[a];
    if (Math.abs(span) < 1e-6) continue;
    const k = (line - r.door[a]) / span;
    if (k < 0 || k > 1) continue;
    const at = r.door[b] + (t[b] - r.door[b]) * k;
    lo = Math.min(lo, at - 0.4);
    hi = Math.max(hi, at + 0.4);
  }
  return [lo, hi];
}

export type Seg = { a: Vec; b: Vec };

/** Wall segments drawn just inside the room rectangle, with the door opening cut out. */
export function roomWalls(r: Room): Seg[] {
  const h = WALL_T / 2;
  const x0 = r.x + h;
  const x1 = r.x + r.w - h;
  const z0 = r.z + h;
  const z1 = r.z + r.d - h;
  const side = doorSide(r);
  const [g0, g1] = doorGap(r, side);
  const edges: Record<Side, Seg> = {
    n: { a: [x0, z0], b: [x1, z0] },
    s: { a: [x0, z1], b: [x1, z1] },
    w: { a: [x0, z0], b: [x0, z1] },
    e: { a: [x1, z0], b: [x1, z1] },
  };
  const out: Seg[] = [];
  const bowSides: Side[] = isBow(r) ? ["e"] : [];
  (Object.keys(edges) as Side[]).forEach((s) => {
    if (bowSides.includes(s)) return;
    let seg = edges[s];
    if (isBow(r) && (s === "n" || s === "s")) {
      seg = { a: seg.a, b: [r.x + r.w - r.d / 2, seg.b[1]] };
    }
    if (s !== side) {
      out.push(seg);
      return;
    }
    const k = s === "n" || s === "s" ? 0 : 1;
    const lo = Math.min(seg.a[k], seg.b[k]);
    const hi = Math.max(seg.a[k], seg.b[k]);
    const cut = (v: number): Vec => (k === 0 ? [v, seg.a[1]] : [seg.a[0], v]);
    if (g0 - lo > 0.25) out.push({ a: cut(lo), b: cut(g0) });
    if (hi - g1 > 0.25) out.push({ a: cut(g1), b: cut(hi) });
  });
  return out;
}

/** Corridor side walls where no room lines the corridor. */
export function corridorWalls(): Seg[] {
  const out: Seg[] = [];
  for (const sign of [-1, 1]) {
    const spans = ROOMS.filter(besideSpine)
      .filter((r) => (sign < 0 ? r.z + r.d <= 0 : r.z >= 0))
      .map((r): [number, number] => [r.x, r.x + r.w])
      .sort((p, q) => p[0] - q[0]);
    let x = SPINE_X0;
    const z = sign * (CORRIDOR_HALF + WALL_T / 2);
    for (const [a, b] of spans) {
      if (a - x > 0.2) out.push({ a: [x, z], b: [a, z] });
      x = Math.max(x, b);
    }
    if (SPINE_X1 - x > 0.2) out.push({ a: [x, z], b: [SPINE_X1, z] });
  }
  return out;
}

/** A door's opening: centre point, the axis its wall runs along and the opening's half width. */
export type Opening = { room: Room; centre: Vec; axis: "x" | "z"; half: number };

export function openings(): Opening[] {
  return ROOMS.map((r) => {
    const side = doorSide(r);
    const [lo, hi] = doorGap(r, side);
    const along: "x" | "z" = side === "n" || side === "s" ? "x" : "z";
    const line =
      side === "n" ? r.z + WALL_T / 2 : side === "s" ? r.z + r.d - WALL_T / 2 : side === "w" ? r.x + WALL_T / 2 : r.x + r.w - WALL_T / 2;
    const mid = (lo + hi) / 2;
    const centre: Vec = along === "x" ? [mid, line] : [line, mid];
    return { room: r, centre, axis: along, half: (hi - lo) / 2 };
  });
}

/** Lays a flat shape (x/y) on the floor, shape y becoming world z. */
export const FLAT: [number, number, number] = [Math.PI / 2, 0, 0];
