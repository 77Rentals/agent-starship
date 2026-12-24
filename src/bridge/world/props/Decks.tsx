import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Furniture } from "../layout";
import { seeded } from "../textures";
import { Builder, addPlant, type LightSpec } from "./kit";
import { SEAT_TOP, piecesOf, sofa, stool, windowFrame, windowWidth } from "./Lounge";
import { local } from "./Labs";
import { WALL_T, roomOf } from "./plan";

/*
 * The Ops center (the channel team's long room) and the server deck (its own crew and
 * their rest corner). Everything static goes into the shared batches; the board's bars are
 * the only moving part, one instanced mesh.
 */

const FRAME = "#3A4160";
const DARK = "#2A3048";
const STEEL = "#8C94A8";
const ORANGE = roomOf("opscenter").accent;
const RASP = roomOf("pideck").accent;
const RASP_SOFT = "#E87FA3";

/** Lane colours on the board: a red, a blue and a purple. */
const LANES = ["#FF6468", "#3D8BFF", "#A06CF5"];

const LEAF = new THREE.IcosahedronGeometry(1, 0);

/* ---------- Ops center: the channel board ---------- */

const BOARD_W = 9.6;
const BOARD_H = 1.4;
const BOARD_Y = 0.75;
const BARS = 18;
/** Where the bars run, across the board (local x). */
const BARS_X0 = -BOARD_W / 2 + 1.55;
const BARS_X1 = BOARD_W / 2 - 0.95;
const BAR_STEP = (BARS_X1 - BARS_X0) / BARS;
const BAR_W = BAR_STEP * 0.66;
const BAR_MAX = 0.27;
const laneY = (i: number) => BOARD_Y + BOARD_H - 0.4 - i * 0.38;
const SCREEN_Z = 0.062;

function wallBoard(b: Builder): void {
  for (const x of [-BOARD_W / 2 + 0.7, 0, BOARD_W / 2 - 0.7]) {
    b.box("solid", [0.12, BOARD_Y, 0.1], STEEL, [x, BOARD_Y / 2, -0.03]);
  }
  b.rbox("solid", [BOARD_W + 0.2, BOARD_H + 0.2, 0.12], 0.05, FRAME, [0, BOARD_Y + BOARD_H / 2, 0]);
  b.plane("detail", BOARD_W, BOARD_H, "#10162b", [0, BOARD_Y + BOARD_H / 2, SCREEN_Z]);
  b.box("glow", [BOARD_W + 0.2, 0.03, 0.13], ORANGE, [0, BOARD_Y + BOARD_H + 0.1, 0]);
  const z = SCREEN_Z + 0.002;
  LANES.forEach((color, i) => {
    const y = laneY(i);
    // A colour chip and two lines standing in for the channel's name, then the lane's baseline.
    b.plane("glow", 0.16, 0.24, color, [-BOARD_W / 2 + 0.3, y + 0.13, z]);
    b.plane("glow", 0.62, 0.05, "#c9d2ea", [-BOARD_W / 2 + 0.82, y + 0.18, z]);
    b.plane("glow", 0.4, 0.04, "#6d7899", [-BOARD_W / 2 + 0.71, y + 0.08, z]);
    b.plane("glow", BARS_X1 - BARS_X0, 0.012, "#2b3557", [(BARS_X0 + BARS_X1) / 2, y - 0.006, z]);
    // A small gauge at the lane's end: a ring of its colour.
    const ring = new THREE.RingGeometry(0.09, 0.12, 24, 1, Math.PI / 2, Math.PI * (1.1 + i * 0.25));
    b.add("glow", ring, color, [BOARD_W / 2 - 0.42, y + 0.13, z]);
    ring.dispose();
  });
  // Days ahead: a strip of cells under the lanes, each lit in the colour of one lane.
  const rnd = seeded(31);
  const cells = 36;
  const cw = (BARS_X1 - BARS_X0) / cells;
  for (let k = 0; k < cells; k++) {
    const r = rnd();
    const color = r < 0.34 ? LANES[0] : r < 0.6 ? LANES[1] : r < 0.76 ? LANES[2] : "#222b47";
    b.plane("glow", cw * 0.8, 0.1, color, [BARS_X0 + cw * (k + 0.5), BOARD_Y + 0.16, z]);
  }
}

function boardLights(p: Furniture): LightSpec[] {
  const out: LightSpec[] = [];
  const rnd = seeded(41);
  LANES.forEach((_, i) => {
    for (let j = 0; j < 3; j++) {
      out.push({
        p: local(p, BOARD_W / 2 - 0.78 + j * 0.09, laneY(i) + 0.02, SCREEN_Z + 0.01),
        color: j === 2 && i === 1 ? "#ffb020" : "#3bff7a",
        size: 0.018,
        mode: rnd() < 0.5 ? "blink" : "pulse",
        rate: 0.3 + rnd(),
        phase: rnd(),
      });
    }
  });
  out.push({ p: local(p, -BOARD_W / 2 + 0.25, BOARD_Y + BOARD_H - 0.1, SCREEN_Z + 0.01), color: "#3bff7a", size: 0.03, mode: "pulse", rate: 0.8, halo: true });
  return out;
}

/* ---------- Ops center: the open floor ---------- */

/** A round meeting table with the channel mix as a lit pie on top, and four stools. */
function meetingTable(b: Builder): void {
  b.cyl("detail", 0.3, 0.32, 0.03, "#3A3F55", [0, 0.015, 0], undefined, 20);
  b.cyl("solid", 0.08, 0.1, 0.62, STEEL, [0, 0.33, 0]);
  b.cyl("solid", 0.72, 0.72, 0.05, "#EEF0F4", [0, 0.665, 0], undefined, 36);
  b.cyl("glow", 0.735, 0.735, 0.014, ORANGE, [0, 0.645, 0], undefined, 36);
  let start = 0.4;
  [0.42, 0.36, 0.22].forEach((share, i) => {
    const wedge = new THREE.CircleGeometry(0.34, 24, start, share * Math.PI * 2 - 0.06);
    b.add("glow", wedge, LANES[i], [0, 0.692, 0], [-Math.PI / 2, 0, 0]);
    wedge.dispose();
    start += share * Math.PI * 2;
  });
  b.cyl("detail", 0.13, 0.13, 0.012, "#141a2c", [0, 0.693, 0], undefined, 20);
  b.rbox("detail", [0.26, 0.02, 0.18], 0.01, DARK, [0.42, 0.7, 0.22], [0, 0.5, 0]);
  b.cyl("detail", 0.04, 0.035, 0.09, "#ffffff", [-0.4, 0.735, 0.3]);
  b.cyl("detail", 0.04, 0.035, 0.09, ORANGE, [-0.3, 0.735, -0.42]);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    b.at(Math.sin(a) * 1.05, 0, Math.cos(a) * 1.05, 0, () => stool(b, ORANGE));
  }
}

const NOTES = ["#FFE27A", "#FF9EC4", "#8FE3FF", "#A8F0A0"];

/** A standing task board: three columns of sticky notes. */
function taskBoard(b: Builder): void {
  for (const s of [-1, 1]) {
    b.box("solid", [0.06, 1.6, 0.06], STEEL, [s * 0.8, 0.8, 0]);
    b.rbox("detail", [0.09, 0.05, 0.5], 0.02, "#5B6178", [s * 0.8, 0.025, 0]);
  }
  b.rbox("solid", [1.7, 1.05, 0.06], 0.03, FRAME, [0, 1.06, 0]);
  b.plane("detail", 1.6, 0.95, "#F6F3EC", [0, 1.06, 0.032]);
  const heads = [ORANGE, "#ffcf6e", "#3bff7a"];
  const rnd = seeded(23);
  for (let c = 0; c < 3; c++) {
    const x = -0.53 + c * 0.53;
    b.plane("glow", 0.44, 0.05, heads[c], [x, 1.46, 0.034]);
    if (c > 0) b.plane("detail", 0.012, 0.84, "#d5d9e3", [x - 0.265, 1.03, 0.034]);
    const count = [4, 3, 2][c];
    for (let n = 0; n < count; n++) {
      const col = n % 2;
      const row = Math.floor(n / 2);
      b.plane("detail", 0.18, 0.15, NOTES[Math.floor(rnd() * NOTES.length)], [x - 0.1 + col * 0.21, 1.3 - row * 0.2 - (col ? 0.04 : 0), 0.036], [0, 0, (rnd() - 0.5) * 0.25]);
    }
  }
}

/** The ops floor: a big inlaid dial where the walking lanes fan out to the desks (flat, nothing to trip on). */
function floorDial(b: Builder): void {
  const flat: [number, number, number] = [-Math.PI / 2, 0, 0];
  const add = (key: "detail" | "glow", geo: THREE.BufferGeometry, color: string, y: number) => {
    b.add(key, geo, color, [0, y, 0], flat);
    geo.dispose();
  };
  add("detail", new THREE.RingGeometry(2.15, 2.3, 72), "#f2b38c", 0.006);
  add("detail", new THREE.CircleGeometry(0.55, 40), "#e9a07a", 0.006);
  let start = Math.PI * 0.62;
  [0.42, 0.36, 0.22].forEach((share, i) => {
    add("glow", new THREE.RingGeometry(1.86, 1.92, 48, 1, start, share * Math.PI * 2 - 0.12), LANES[i], 0.007);
    start += share * Math.PI * 2;
  });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 6 === 0 ? 1.45 : 1.6;
    b.box("detail", [0.04, 0.004, 2.05 - r], "#f2b38c", [Math.sin(a) * (r + 2.05) / 2, 0.007, Math.cos(a) * (r + 2.05) / 2], [0, a, 0]);
  }
}

/** A long low planter along a wall. */
function planter(b: Builder, len: number): void {
  b.rbox("solid", [len, 0.4, 0.42], 0.05, "#F6F3EC", [0, 0.2, 0]);
  b.box("glow", [len - 0.12, 0.02, 0.01], ORANGE, [0, 0.3, 0.212]);
  b.box("detail", [len - 0.08, 0.02, 0.34], "#6b4a33", [0, 0.39, 0]);
  const n = Math.max(2, Math.round(len / 0.55));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + 0.3 + ((len - 0.6) * i) / (n - 1);
    const r = 0.16 + (i % 3) * 0.04;
    b.add("solid", LEAF, i % 2 ? "#3FA36B" : "#5BBF7E", [x, 0.5 + r * 0.6, (i % 2 ? 0.05 : -0.05)], [0, i, 0], [r, r * 1.2, r]);
  }
}

/* ---------- Server deck ---------- */

const RACK_UNITS = 6;
const RACK_W = 0.38;
const unitY = (u: number) => 0.2 + u * 0.18;

/** A small server rack: dark cabinet, raspberry top trim, six units with vents (lights in piDeckLights). */
function serverRack(b: Builder): void {
  b.rbox("solid", [RACK_W, 1.28, 0.38], 0.03, DARK, [0, 0.64, 0]);
  b.box("glow", [RACK_W + 0.02, 0.025, 0.39], RASP, [0, 1.29, 0]);
  for (let u = 0; u < RACK_UNITS; u++) {
    b.box("detail", [RACK_W - 0.06, 0.14, 0.02], FRAME, [0, unitY(u), 0.195]);
    for (let k = 0; k < 3; k++) b.box("detail", [0.14, 0.01, 0.01], "#141a2c", [0.07, unitY(u) - 0.03 + k * 0.03, 0.207]);
  }
}

/** Board tilt on its stand, radians about local x: the top leans toward the room. */
const BOARD_TILT = 0.6;
const BOARD_TOP = 0.72;

/** A little computer board on a stand: green board, chips, ports and a pin header. */
function piBoard(b: Builder): void {
  b.cyl("detail", 0.24, 0.26, 0.03, "#3A3F55", [0, 0.015, 0], undefined, 20);
  b.cyl("solid", 0.1, 0.14, BOARD_TOP - 0.06, "#EEF0F4", [0, (BOARD_TOP - 0.06) / 2, 0]);
  b.cyl("glow", 0.12, 0.12, 0.02, RASP, [0, BOARD_TOP - 0.06, 0], undefined, 18);
  b.frame([0, BOARD_TOP, 0], [BOARD_TILT, 0, 0], () => {
    b.rbox("detail", [0.5, 0.03, 0.34], 0.012, "#1f7a4d", [0, 0, 0]);
    b.box("detail", [0.13, 0.03, 0.13], DARK, [-0.04, 0.025, 0.02]);
    b.box("detail", [0.07, 0.02, 0.06], "#3A3F55", [0.07, 0.02, 0.05]);
    for (const z of [-0.1, 0.01, 0.12]) b.box("detail", [0.1, 0.07, 0.08], "#C7CCD8", [0.21, 0.045, z]);
    b.box("detail", [0.32, 0.03, 0.035], "#14181f", [-0.06, 0.03, -0.14]);
    b.box("detail", [0.3, 0.012, 0.02], "#E8B54A", [-0.06, 0.05, -0.14]);
  });
}

/** A world point on the tilted board (x across, z up the board), for its LEDs. */
function onBoard(p: Furniture, x: number, z: number): [number, number, number] {
  const y = 0.03;
  const yy = y * Math.cos(BOARD_TILT) - z * Math.sin(BOARD_TILT);
  const zz = y * Math.sin(BOARD_TILT) + z * Math.cos(BOARD_TILT);
  return local(p, x, BOARD_TOP + yy, zz);
}

const CLAPPER_SCALE = 1.35;

/** A film clapperboard, open, on a little round side table (Video clips). */
function clapper(b: Builder): void {
  b.cyl("detail", 0.13, 0.14, 0.02, "#3A3F55", [0, 0.01, 0], undefined, 16);
  b.cyl("detail", 0.025, 0.025, 0.48, STEEL, [0, 0.25, 0], undefined, 8);
  b.cyl("solid", 0.17, 0.17, 0.03, "#EEF0F4", [0, 0.5, 0], undefined, 20);
  b.frame([0, 0.515, 0], [-0.22, 0, 0], () => {
    b.rbox("solid", [0.3, 0.21, 0.025], 0.01, "#1d2233", [0, 0.105, 0]);
    for (const y of [0.06, 0.11, 0.16]) b.box("detail", [0.24, 0.006, 0.004], "#c9d2ea", [0, y, 0.014]);
    b.box("glow", [0.04, 0.04, 0.004], RASP, [0.1, 0.035, 0.014]);
    // Fixed bar along the top, then the hinged stick swung open.
    const stripes = (pos: [number, number, number], rot: [number, number, number]) =>
      b.frame(pos, rot, () => {
        for (let i = 0; i < 6; i++) b.box("detail", [0.05, 0.045, 0.028], i % 2 ? "#F6F3EC" : "#14181f", [-0.125 + i * 0.05, 0, 0], [0, 0, 0.5]);
      });
    stripes([0, 0.235, 0], [0, 0, 0]);
    stripes([-0.01, 0.3, 0], [0, 0, 0.42]);
  });
}

/** A gilt portrait on a post: a wizard in a starry robe (Talking portrait). */
function portrait(b: Builder): void {
  b.box("solid", [0.06, 0.82, 0.06], STEEL, [0, 0.41, -0.03]);
  b.rbox("solid", [0.62, 0.78, 0.07], 0.03, "#C9A24A", [0, 1.18, 0]);
  b.rbox("detail", [0.54, 0.7, 0.02], 0.01, "#8A6A2A", [0, 1.18, 0.03]);
  b.plane("detail", 0.48, 0.64, "#2a1f4a", [0, 1.18, 0.042]);
  const z = 0.044;
  const robe = new THREE.CircleGeometry(0.2, 20, 0, Math.PI);
  b.add("detail", robe, "#4b2f96", [0, 0.87, z]);
  robe.dispose();
  const face = new THREE.CircleGeometry(0.075, 20);
  b.add("detail", face, "#F2C9A0", [0, 1.16, z + 0.001]);
  face.dispose();
  const tri = (pts: [number, number][]) => {
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
    return new THREE.ShapeGeometry(s);
  };
  const beard = tri([[-0.07, 0.01], [0.07, 0.01], [0, -0.17]]);
  b.add("detail", beard, "#F6F3EC", [0, 1.12, z + 0.002]);
  beard.dispose();
  const hat = tri([[-0.13, 0], [0.13, 0], [0.05, 0.27]]);
  b.add("detail", hat, "#5a3fa8", [0, 1.21, z + 0.002]);
  hat.dispose();
  b.plane("detail", 0.3, 0.035, "#3e2a7a", [0, 1.215, z + 0.003]);
  for (const [x, y] of [[-0.16, 1.4], [0.15, 1.33], [0.17, 0.98], [-0.17, 1.05]] as const) {
    const star = new THREE.CircleGeometry(0.014, 6);
    b.add("glow", star, "#ffcf6e", [x, y, z + 0.002]);
    star.dispose();
  }
}

/** A bench along a wall that seats two like a sofa: raspberry cushions on a slate base. */
function restBench(b: Builder): void {
  const len = 1.8;
  b.rbox("solid", [len, 0.22, 0.62], 0.05, "#5B6178", [0, 0.13, 0]);
  for (const x of [-0.45, 0.45]) {
    b.rbox("solid", [0.84, 0.1, 0.54], 0.045, RASP_SOFT, [x, SEAT_TOP - 0.05, 0.03]);
    b.rbox("detail", [0.78, 0.26, 0.08], 0.035, RASP_SOFT, [x, 0.52, -0.2], [-0.14, 0, 0]);
  }
  b.rbox("solid", [len, 0.46, 0.12], 0.05, "#5B6178", [0, 0.45, -0.27]);
  for (const s of [-1, 1]) b.rbox("solid", [0.1, 0.3, 0.6], 0.04, "#5B6178", [s * (len / 2 - 0.02), 0.3, 0]);
  b.box("glow", [len - 0.12, 0.02, 0.01], RASP, [0, 0.07, 0.312]);
  b.rbox("detail", [0.28, 0.24, 0.09], 0.04, "#F5CF6A", [-len / 2 + 0.3, 0.5, -0.14], [-0.25, 0.3, 0.1]);
}

/** A coffee corner: a low cabinet with a little machine and two mugs. */
function coffeeNook(b: Builder): void {
  b.rbox("solid", [0.56, 0.72, 0.44], 0.04, "#EEF0F4", [0, 0.36, 0]);
  b.box("glow", [0.5, 0.02, 0.01], RASP, [0, 0.6, 0.222]);
  b.rbox("detail", [0.6, 0.04, 0.48], 0.015, "#C98F4F", [0, 0.74, 0]);
  b.rbox("solid", [0.22, 0.32, 0.22], 0.03, DARK, [-0.1, 0.92, -0.06]);
  b.box("detail", [0.16, 0.05, 0.08], "#3A3F55", [-0.1, 0.96, 0.08]);
  b.box("detail", [0.16, 0.015, 0.12], STEEL, [-0.1, 0.77, 0.07]);
  b.plane("glow", 0.1, 0.05, "#7fd0ff", [-0.1, 1.02, 0.051]);
  b.cyl("detail", 0.035, 0.03, 0.08, "#ffffff", [0.14, 0.8, 0.08]);
  b.cyl("detail", 0.035, 0.03, 0.08, RASP, [0.15, 0.8, -0.08]);
}

/* ---------- Building and lights ---------- */

/** Where the room's extras stand, from its edges (their walking lanes stay clear: see the plan). */
function extras() {
  const ops = roomOf("opscenter");
  const pi = roomOf("pideck");
  const inner = WALL_T + 0.02;
  return {
    table: [ops.x + 2.9, ops.z + ops.d - 3.0] as [number, number],
    dial: [ops.x + ops.w / 2, ops.z + ops.d - 3.4] as [number, number],
    taskBoard: [ops.x + ops.w - 2.2, ops.z + ops.d - 3.4] as [number, number],
    planter: [ops.x + ops.w - 3.9, ops.z + ops.d - inner - 0.25] as [number, number],
    coffee: [pi.x + pi.w - inner - 0.24, pi.z + inner + 0.3] as [number, number],
  };
}

/**
 * The server deck's wall pieces as drawn. The camera looks from the south west, so things on the
 * west wall that face east show it their backs: the rack, the clapper and the portrait turn to
 * face down the room (the rack also backs into its corner, clear of the first desk).
 */
const shown = (p: Furniture, facing: number, dx: number, dz: number): Furniture => ({
  ...p,
  pos: [p.pos[0] + dx, p.pos[1] + dz],
  facing,
});
const DOWN_ROOM = -0.3;
const racks = () => piecesOf("pideck", "server-rack").map((p) => shown(p, 0, -0.1, -0.1));
const clappers = () => piecesOf("pideck", "clapper").map((p) => shown(p, DOWN_ROOM, 0.05, 0));
const portraits = () => piecesOf("pideck", "portrait-frame").map((p) => shown(p, DOWN_ROOM, 0.3, 0));

export function addDecks(b: Builder): void {
  const e = extras();
  piecesOf("opscenter", "wall-board").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => wallBoard(b)));
  piecesOf("opscenter", "plant").forEach((p) => addPlant(b, p.pos[0], p.pos[1]));
  b.at(e.dial[0], 0, e.dial[1], 0, () => floorDial(b));
  b.at(e.table[0], 0, e.table[1], 0, () => meetingTable(b));
  b.at(e.taskBoard[0], 0, e.taskBoard[1], -0.6, () => taskBoard(b));
  b.at(e.planter[0], 0, e.planter[1], Math.PI, () => planter(b, 2.6));

  racks().forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => serverRack(b)));
  piecesOf("pideck", "pi-board").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => piBoard(b)));
  clappers().forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => clapper(b), CLAPPER_SCALE));
  portraits().forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => portrait(b)));
  piecesOf("pideck", "window").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => windowFrame(b, windowWidth(p), RASP)));
  piecesOf("pideck", "rest-bench").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => restBench(b)));
  piecesOf("pideck", "armchair").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => sofa(b, RASP_SOFT, 0.86)));
  b.at(e.coffee[0], 0, e.coffee[1], -Math.PI / 2, () => coffeeNook(b));
  // A rug at the feet of whoever sits on the bench.
  piecesOf("pideck", "rest-bench").forEach((p) =>
    b.at(p.pos[0], 0, p.pos[1], p.facing, () => {
      b.rbox("detail", [2.0, 0.008, 1.0], 0.04, "#C9708F", [0, 0.006, 0.8]);
      b.rbox("detail", [1.8, 0.009, 0.8], 0.04, "#E3A2B8", [0, 0.007, 0.8]);
    }),
  );
}

export function decksLights(): LightSpec[] {
  const out: LightSpec[] = [];
  for (const p of piecesOf("opscenter", "wall-board")) out.push(...boardLights(p));
  const rnd = seeded(57);
  for (const rack of racks()) {
    for (let u = 0; u < RACK_UNITS; u++) {
      for (let j = 0; j < 3; j++) {
        const c = rnd();
        out.push({
          p: local(rack, -0.13 + j * 0.04, unitY(u), 0.21),
          color: j === 0 ? "#3bff7a" : c < 0.5 ? "#6FE7FF" : c < 0.8 ? "#ffb020" : RASP,
          size: 0.014,
          mode: j === 0 ? "steady" : rnd() < 0.6 ? "flicker" : "blink",
          rate: 0.4 + rnd() * 1.6,
          phase: rnd(),
        });
      }
    }
  }
  for (const p of piecesOf("pideck", "pi-board")) {
    out.push({ p: onBoard(p, 0.17, 0.13), color: "#ff4d4d", size: 0.014 });
    out.push({ p: onBoard(p, 0.17, 0.09), color: "#3bff7a", size: 0.014, mode: "flicker", rate: 0.9 });
  }
  for (const p of portraits()) {
    for (const x of [-0.028, 0.028]) out.push({ p: local(p, x, 1.175, 0.05), color: "#9ff5ff", size: 0.011, mode: "pulse", rate: 0.25 });
    out.push({ p: local(p, 0, 1.6, 0.04), color: "#C9A7FF", size: 0.02, mode: "pulse", rate: 0.25, halo: true });
  }
  const e = extras();
  const nook: Furniture = { kind: "coffee", room: "pideck", pos: e.coffee, facing: -Math.PI / 2 };
  out.push({ p: local(nook, 0.0, 0.88, 0.06), color: "#3bff7a", size: 0.012, mode: "pulse", rate: 0.5 });
  return out;
}

/* ---------- The board's live bars ---------- */

const barGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

type Bar = { x: number; y: number; z: number; yaw: number; rate: number; phase: number };

/** The bars on the Ops center board rise and fall slowly, like live channel numbers. */
export function DecksLive() {
  const bars = useMemo<Bar[]>(() => {
    const out: Bar[] = [];
    const rnd = seeded(71);
    for (const p of piecesOf("opscenter", "wall-board")) {
      LANES.forEach((_, i) => {
        for (let k = 0; k < BARS; k++) {
          const [x, y, z] = local(p, BARS_X0 + BAR_STEP * (k + 0.5), laneY(i), SCREEN_Z + 0.004);
          out.push({ x, y, z, yaw: p.facing, rate: 0.18 + rnd() * 0.35, phase: rnd() * Math.PI * 2 });
        }
      });
    }
    return out;
  }, []);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
  const o = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => () => mat.dispose(), [mat]);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const c = new THREE.Color();
    bars.forEach((_, i) => m.setColorAt(i, c.set(LANES[Math.floor(i / BARS) % LANES.length])));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [bars]);

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const t = clock.elapsedTime;
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      const level = 0.5 + 0.32 * Math.sin(t * bar.rate + bar.phase) + 0.18 * Math.sin(t * bar.rate * 2.3 + bar.phase * 1.7);
      o.position.set(bar.x, bar.y, bar.z);
      o.rotation.set(0, bar.yaw, 0);
      o.scale.set(BAR_W, 0.03 + BAR_MAX * Math.max(0, Math.min(1, level)), 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  if (!bars.length) return null;
  return <instancedMesh ref={mesh} args={[barGeo, mat, bars.length]} frustumCulled={false} />;
}
