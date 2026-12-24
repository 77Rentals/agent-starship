import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ACTIVITY_SPOTS, FURNITURE, type Furniture, type RoomKey } from "../layout";
import { chessMove } from "../poses";
import { spaceTexture } from "../textures";
import { Builder, addPlant, type LightSpec } from "./kit";

export const piecesOf = (room: RoomKey, kind: string): Furniture[] => FURNITURE.filter((f) => f.room === room && f.kind === kind);
const one = (room: RoomKey, kind: string): Furniture | undefined => piecesOf(room, kind)[0];

const ACCENT = "#4CB89A";
const SOFAS = ["#E68A5C", "#5C8FE6"];
const WOOD = "#C98F4F";
const DARK = "#2A3048";

/** Seat tops sit at this height, like the console stools, so a seated figure fits either. */
export const SEAT_TOP = 0.36;

export function sofa(b: Builder, color: string, width: number): void {
  const cushion = `#${new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.18).getHexString()}`;
  const seats = width > 1 ? [-width / 4 + 0.02, width / 4 - 0.02] : [0];
  b.rbox("solid", [width, 0.22, 0.74], 0.07, color, [0, 0.14, 0]);
  seats.forEach((x) => b.rbox("solid", [width / seats.length - 0.08, 0.11, 0.6], 0.05, cushion, [x, SEAT_TOP - 0.055, 0.04]));
  b.rbox("solid", [width, 0.46, 0.2], 0.08, color, [0, 0.42, -0.29]);
  for (const s of [-1, 1]) {
    b.rbox("solid", [0.18, 0.42, 0.74], 0.07, color, [s * (width / 2 - 0.02), 0.27, 0]);
    b.cyl("detail", 0.03, 0.025, 0.06, "#3A3F55", [s * (width / 2 - 0.1), 0.03, 0.26]);
    b.cyl("detail", 0.03, 0.025, 0.06, "#3A3F55", [s * (width / 2 - 0.1), 0.03, -0.26]);
  }
  if (width > 1) {
    b.rbox("detail", [0.3, 0.26, 0.1], 0.05, "#F5CF6A", [-width / 2 + 0.3, 0.5, -0.16], [-0.25, 0.3, 0.1]);
    b.rbox("detail", [0.3, 0.26, 0.1], 0.05, "#F6F3EC", [width / 2 - 0.3, 0.5, -0.16], [-0.25, -0.3, -0.1]);
  }
}

function coffeeTable(b: Builder): void {
  b.cyl("solid", 0.47, 0.47, 0.05, WOOD, [0, 0.32, 0], undefined, 28);
  b.cyl("detail", 0.07, 0.09, 0.3, "#3A3F55", [0, 0.15, 0]);
  b.cyl("detail", 0.24, 0.24, 0.03, "#3A3F55", [0, 0.015, 0], undefined, 20);
  b.cyl("detail", 0.045, 0.04, 0.09, "#ffffff", [0.18, 0.39, 0.1]);
  b.rbox("detail", [0.22, 0.035, 0.16], 0.01, "#D9534F", [-0.14, 0.362, -0.06], [0, 0.3, 0]);
  b.rbox("detail", [0.2, 0.03, 0.15], 0.01, "#4FA3E0", [-0.13, 0.394, -0.05], [0, 0.1, 0]);
  b.cyl("detail", 0.05, 0.04, 0.1, "#F6F3EC", [0.05, 0.395, -0.2]);
  b.sphere("detail", [0.07, 0.06, 0.07], "#5BBF7E", [0.05, 0.48, -0.2]);
  // A round rug under it.
  b.cyl("detail", 1.35, 1.35, 0.008, "#D9A07F", [0, 0.006, 0], undefined, 40);
  b.cyl("detail", 1.15, 1.15, 0.009, "#E8BE9F", [0, 0.007, 0], undefined, 40);
}

function bar(b: Builder): void {
  b.rbox("solid", [1.8, 0.74, 0.5], 0.05, "#3A4160", [0, 0.37, 0]);
  b.rbox("solid", [1.92, 0.05, 0.62], 0.02, "#EEF0F4", [0, 0.765, 0.03]);
  b.box("glow", [1.76, 0.03, 0.01], ACCENT, [0, 0.62, 0.252]);
  // Back bar standing against the wall: shelves of bottles under a glowing trim.
  b.rbox("solid", [1.8, 1.05, 0.08], 0.03, DARK, [0, 1.02, -0.4]);
  b.box("glow", [1.8, 0.03, 0.09], ACCENT, [0, 1.55, -0.4]);
  const bottles = ["#E8B54A", "#4FA3E0", "#D9534F", "#5BBF7E", "#C9A7FF", "#FFFFFF"];
  [0.9, 1.25].forEach((y, row) => {
    b.box("detail", [1.6, 0.03, 0.18], "#8C94A8", [0, y, -0.3]);
    b.box("glow", [1.6, 0.012, 0.012], "#ffcf6e", [0, y - 0.02, -0.21]);
    for (let i = 0; i < 6; i++) {
      const x = -0.62 + i * 0.25 + row * 0.08;
      const c = bottles[(i + row * 2) % bottles.length];
      b.cyl("detail", 0.035, 0.04, 0.16, c, [x, y + 0.095, -0.3]);
      b.cyl("detail", 0.012, 0.018, 0.05, c, [x, y + 0.2, -0.3]);
    }
  });
  for (const x of [-0.45, 0.45]) {
    b.cyl("detail", 0.15, 0.16, 0.03, "#8C94A8", [x, 0.015, 0.62], undefined, 16);
    b.cyl("detail", 0.03, 0.03, 0.48, "#8C94A8", [x, 0.26, 0.62]);
    b.cyl("solid", 0.17, 0.15, 0.06, ACCENT, [x, 0.52, 0.62], undefined, 18);
  }
}

/** Replicator alcove: where the glow and the cup appear. Local to the cabinet. */
const ALCOVE: [number, number, number] = [0, 0.98, 0.215];

function replicator(b: Builder): void {
  b.rbox("solid", [0.92, 1.55, 0.44], 0.06, "#EEF0F4", [0, 0.775, 0]);
  b.box("detail", [0.62, 0.46, 0.04], "#1a2134", [ALCOVE[0], ALCOVE[1], 0.205]);
  b.box("glow", [0.68, 0.025, 0.02], ACCENT, [0, ALCOVE[1] + 0.25, 0.225]);
  b.box("glow", [0.68, 0.025, 0.02], ACCENT, [0, ALCOVE[1] - 0.25, 0.225]);
  b.box("glow", [0.025, 0.5, 0.02], ACCENT, [-0.33, ALCOVE[1], 0.225]);
  b.box("glow", [0.025, 0.5, 0.02], ACCENT, [0.33, ALCOVE[1], 0.225]);
  b.cyl("detail", 0.08, 0.1, 0.02, "#8C94A8", [0, ALCOVE[1] - 0.22, 0.17]);
  b.box("detail", [0.5, 0.12, 0.02], DARK, [0, 0.5, 0.225]);
  b.box("glow", [0.3, 0.02, 0.01], "#ffcf6e", [-0.05, 0.5, 0.237]);
}

const BOARD = 0.6;
const SQUARE = BOARD / 8;

function chessTable(b: Builder): void {
  b.cyl("detail", 0.26, 0.26, 0.03, "#3A3F55", [0, 0.015, 0], undefined, 20);
  b.cyl("solid", 0.07, 0.1, 0.52, "#8C94A8", [0, 0.27, 0]);
  b.rbox("solid", [0.76, 0.05, 0.76], 0.03, DARK, [0, 0.545, 0]);
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      b.box("glow", [SQUARE - 0.004, 0.006, SQUARE - 0.004], (i + j) % 2 ? "#1d4f66" : "#3a8fb0", [
        (i - 3.5) * SQUARE,
        0.573,
        (j - 3.5) * SQUARE,
      ]);
    }
  }
  b.box("glow", [BOARD + 0.04, 0.004, 0.012], "#6FE7FF", [0, 0.572, BOARD / 2 + 0.02]);
  b.box("glow", [BOARD + 0.04, 0.004, 0.012], "#6FE7FF", [0, 0.572, -BOARD / 2 - 0.02]);
}

/** A low stool for a chess player, seat top at SEAT_TOP. */
export function stool(b: Builder, color = ACCENT): void {
  b.cyl("detail", 0.17, 0.18, 0.03, "#8C94A8", [0, 0.015, 0], undefined, 16);
  b.cyl("detail", 0.035, 0.035, SEAT_TOP - 0.08, "#8C94A8", [0, (SEAT_TOP - 0.08) / 2 + 0.02, 0]);
  b.cyl("solid", 0.2, 0.18, 0.07, color, [0, SEAT_TOP - 0.035, 0], undefined, 18);
}

/** The panoramic window: width and height of the glass, bottom edge height. */
const WIN_W = 4.4;
const WIN_H = 1.15;
const WIN_Y = 0.45;
/** The server deck is narrow, so its window is too. */
const ROOM_WIN_W: Partial<Record<RoomKey, number>> = { pideck: 2.6 };
export const windowWidth = (p: Furniture): number => ROOM_WIN_W[p.room] ?? WIN_W;

export function windowFrame(b: Builder, w = WIN_W, accent = ACCENT): void {
  const c = "#3A4160";
  b.box("solid", [w + 0.24, 0.1, 0.14], c, [0, WIN_Y - 0.05, 0]);
  b.box("solid", [w + 0.24, 0.1, 0.14], c, [0, WIN_Y + WIN_H + 0.05, 0]);
  for (const s of [-1, 1]) b.box("solid", [0.12, WIN_H + 0.2, 0.14], c, [s * (w / 2 + 0.06), WIN_Y + WIN_H / 2, 0]);
  const panes = Math.max(2, Math.round(w / 1.47));
  for (let i = 1; i < panes; i++) b.box("detail", [0.05, WIN_H, 0.08], c, [-w / 2 + (w * i) / panes, WIN_Y + WIN_H / 2, 0.02]);
  b.box("glow", [w, 0.02, 0.02], accent, [0, WIN_Y + 0.01, 0.08]);
}

/**
 * The starfield behind every window on board, one mesh: each pane's texture span matches its
 * width, so the stars drift past all of them at the same size and speed.
 */
function windowGlass(): THREE.BufferGeometry | null {
  const parts = FURNITURE.filter((f) => f.kind === "window").map((p) => {
    const w = windowWidth(p);
    const g = new THREE.PlaneGeometry(w, WIN_H);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (w / WIN_W));
    g.rotateY(p.facing);
    g.translate(p.pos[0] - Math.sin(p.facing) * 0.02, WIN_Y + WIN_H / 2, p.pos[1] - Math.cos(p.facing) * 0.02);
    return g;
  });
  if (!parts.length) return null;
  const out = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return out;
}

export function addLounge(b: Builder): void {
  piecesOf("lounge", "sofa").forEach((p, i) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => sofa(b, SOFAS[i % 2], 1.75)));
  piecesOf("lounge", "armchair").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => sofa(b, "#E8B54A", 0.86)));
  piecesOf("lounge", "coffee-table").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => coffeeTable(b)));
  piecesOf("lounge", "bar").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => bar(b)));
  piecesOf("lounge", "replicator").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => replicator(b)));
  piecesOf("lounge", "chess-table").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => chessTable(b)));
  ACTIVITY_SPOTS.filter((s) => s.kind === "chess").forEach((s) => b.at(s.pos[0], 0, s.pos[1], s.facing, () => stool(b)));
  piecesOf("lounge", "window").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => windowFrame(b)));
  piecesOf("lounge", "plant").forEach((p) => addPlant(b, p.pos[0], p.pos[1]));
}

export function loungeLights(): LightSpec[] {
  const r = one("lounge", "replicator");
  if (!r) return [];
  const s = Math.sin(r.facing);
  const c = Math.cos(r.facing);
  // A point local to the cabinet, turned into world space.
  const w = (x: number, y: number, z: number): [number, number, number] => [r.pos[0] + x * c + z * s, y, r.pos[1] - x * s + z * c];
  return [
    { p: w(0.3, 0.5, 0.24), color: "#3bff7a", size: 0.022, mode: "pulse", rate: 0.6 },
    { p: w(0.36, 1.45, 0.23), color: "#6FE7FF", size: 0.025, mode: "blink", rate: 0.35 },
  ];
}

/* ---------- Moving parts ---------- */

const pawn = (() => {
  const b = new Builder();
  b.cyl("glow", 0.022, 0.028, 0.012, "#ffffff", [0, 0.006, 0], undefined, 10);
  b.cyl("glow", 0.01, 0.02, 0.05, "#ffffff", [0, 0.035, 0], undefined, 10);
  b.sphere("glow", 0.018, "#ffffff", [0, 0.068, 0]);
  return b.build().glow as THREE.BufferGeometry;
})();

/** Chess pieces: [file, rank] on the 8 by 8 board, six a side. */
const PIECES: [number, number][] = [
  [1, 0], [3, 0], [4, 0], [6, 1], [2, 1], [5, 1],
  [1, 7], [3, 6], [4, 7], [6, 6], [2, 7], [5, 6],
];
const CYAN = new THREE.Color("#6FE7FF");
const PINK = new THREE.Color("#FF8AD8");

const alcoveGeo = new THREE.PlaneGeometry(0.58, 0.42);
const REP_IDLE = new THREE.Color("#1d6f63");
const REP_ON = new THREE.Color("#c9fff4");

/** The lounge's moving parts: stars past the window, flickering chess pieces, the replicator glow. */
export function LoungeLive({
  replicatorActive,
  replicator,
  night,
}: {
  replicatorActive: boolean;
  /** A crew member at the replicator lights it until this time (performance.now ms). */
  replicator?: { until: number };
  night: boolean;
}) {
  const glass = useMemo(windowGlass, []);
  const rep = one("lounge", "replicator");
  const chess = one("lounge", "chess-table");
  const space = useMemo(() => {
    const t = spaceTexture().clone();
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = 0.55;
    return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
  }, []);
  const glow = useMemo(
    () => new THREE.MeshBasicMaterial({ color: REP_IDLE, transparent: true, opacity: 0.9, toneMapped: false }),
    [],
  );
  const pieces = useRef<THREE.InstancedMesh>(null);
  const pieceMat = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    [],
  );
  const o = useMemo(() => new THREE.Object3D(), []);
  const tmp = useMemo(() => new THREE.Color(), []);
  const heat = useRef(0);
  const move = useMemo(() => ({ side: 0 as 0 | 1, piece: 0, k: 0 }), []);

  useEffect(
    () => () => {
      space.map?.dispose();
      space.dispose();
      glow.dispose();
      pieceMat.dispose();
      glass?.dispose();
    },
    [space, glow, pieceMat, glass],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    if (space.map) space.map.offset.x = (space.map.offset.x + dt * 0.012) % 1;
    space.color.setScalar(night ? 1.1 : 0.95);

    const active = replicatorActive || (replicator ? performance.now() < replicator.until : false);
    heat.current += ((active ? 1 : 0) - heat.current) * Math.min(1, dt * 3);
    const shimmer = 0.5 + 0.5 * Math.sin(t * (active ? 9 : 1.4));
    glow.color.copy(REP_IDLE).lerp(REP_ON, heat.current * (0.7 + 0.3 * shimmer));
    glow.opacity = 0.75 + 0.2 * shimmer * (0.3 + heat.current);

    const m = pieces.current;
    if (!m || !chess) return;
    // Each beat one piece glides forward a square and back; the sides take turns, like the players' hands.
    const { piece: mover, k } = chessMove(t, move);
    const cs = Math.cos(chess.facing);
    const sn = Math.sin(chess.facing);
    for (let i = 0; i < PIECES.length; i++) {
      const dir = i < 6 ? 1 : -1;
      const lz = (PIECES[i][1] - 3.5 + (i === mover ? dir * k : 0)) * SQUARE;
      const lx = (PIECES[i][0] - 3.5) * SQUARE;
      o.position.set(chess.pos[0] + lx * cs + lz * sn, 0.58 + Math.sin(t * 2 + i) * 0.006, chess.pos[1] - lx * sn + lz * cs);
      o.scale.setScalar(i % 3 === 0 ? 1.35 : 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      const flicker = Math.sin(t * 23 + i * 7) * Math.sin(t * 3.7 + i) > 0.82 ? 0.25 : 0.85 + 0.15 * Math.sin(t * 11 + i);
      m.setColorAt(i, tmp.copy(i < 6 ? CYAN : PINK).multiplyScalar(flicker));
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      {glass && <mesh geometry={glass} material={space} />}
      {rep && (
        <group position={[rep.pos[0], 0, rep.pos[1]]} rotation={[0, rep.facing, 0]}>
          <mesh geometry={alcoveGeo} material={glow} position={[ALCOVE[0], ALCOVE[1], ALCOVE[2] + 0.012]} />
        </group>
      )}
      <instancedMesh ref={pieces} args={[pawn, pieceMat, PIECES.length]} frustumCulled={false} />
    </group>
  );
}
