import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Furniture } from "../layout";
import { MAP_CITIES, opsMapTexture, seeded } from "../textures";
import { Builder, addCrate, addPlant, type LightSpec } from "./kit";
import { piecesOf } from "./Lounge";
import { roomOf } from "./plan";

const DARK = "#2A3048";
const FRAME = "#3A4160";
const OPS = "#D9534F";
const SCI = "#4FA3E0";
const HOLO = "#6FE7FF";

/** A point local to a piece (x across its front, z out of it), in world space. */
export function local(p: Furniture, x: number, y: number, z: number): [number, number, number] {
  const s = Math.sin(p.facing);
  const c = Math.cos(p.facing);
  return [p.pos[0] + x * c + z * s, y, p.pos[1] - x * s + z * c];
}

/* ---------- Operations ---------- */

const MAP_W = 4.4;
const MAP_H = 1.3;
const MAP_Y = 0.42;

function wallMap(b: Builder): void {
  b.rbox("solid", [MAP_W + 0.2, MAP_H + 0.2, 0.1], 0.05, FRAME, [0, MAP_Y + MAP_H / 2, 0]);
  b.box("glow", [MAP_W + 0.2, 0.025, 0.11], OPS, [0, MAP_Y - 0.09, 0]);
  b.rbox("detail", [0.9, 0.36, 0.1], 0.04, FRAME, [0, MAP_Y - 0.08, 0.02]);
}

const PANEL_W = 1.3;
const PANEL_H = 0.9;
const PANEL_Y = 0.5;

function statusPanel(b: Builder, seed: number): void {
  b.rbox("solid", [PANEL_W + 0.14, PANEL_H + 0.14, 0.09], 0.04, FRAME, [0, PANEL_Y + PANEL_H / 2, 0]);
  b.plane("detail", PANEL_W, PANEL_H, "#141a2c", [0, PANEL_Y + PANEL_H / 2, 0.047]);
  const rnd = seeded(seed);
  const bars = ["#ff8a80", "#ffcf6e", "#ffffff", "#6FE7FF"];
  for (let i = 0; i < 7; i++) {
    const h = 0.08 + rnd() * 0.3;
    b.plane("glow", 0.09, h, bars[i % bars.length], [-0.5 + i * 0.12, PANEL_Y + 0.08 + h / 2, 0.05]);
  }
  b.plane("glow", PANEL_W - 0.1, 0.012, "#ffffff", [0, PANEL_Y + 0.07, 0.05]);
}

/** Map routes in the map's own uv (0..1 across, 0..1 down), as quadratic curves between cities. */
function routes(): [number, number][][] {
  const pairs: [number, number, number][] = [
    [0, 1, -0.12],
    [0, 2, 0.1],
    [1, 2, 0.12],
  ];
  return pairs.map(([a, c, bend]) => {
    const A = MAP_CITIES[a];
    const C = MAP_CITIES[c];
    const mx = (A.u + C.u) / 2 - (C.v - A.v) * bend;
    const my = (A.v + C.v) / 2 + (C.u - A.u) * bend;
    const pts: [number, number][] = [];
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      const u = (1 - t) * (1 - t) * A.u + 2 * (1 - t) * t * mx + t * t * C.u;
      const v = (1 - t) * (1 - t) * A.v + 2 * (1 - t) * t * my + t * t * C.v;
      pts.push([u, v]);
    }
    return pts;
  });
}

/** Status panels stand in Operations and in the Ops center. */
const statusPanels = (): Furniture[] => [...piecesOf("ops", "status-panel"), ...piecesOf("opscenter", "status-panel")];

/* ---------- Science lab ---------- */

const TUBE_COLORS = ["#5BEA9A", "#FF8AD8", "#6FE7FF", "#FFCF6E"];
const TUBE_X = [-0.42, -0.14, 0.14, 0.42];
const TUBE_R = 0.09;
const TUBE_H = 0.62;
const TUBE_Y = 0.62;

function tubeRack(b: Builder): void {
  b.rbox("solid", [1.2, 0.6, 0.45], 0.04, "#EEF0F4", [0, 0.3, 0]);
  b.box("glow", [1.1, 0.02, 0.01], SCI, [0, 0.5, 0.23]);
  TUBE_X.forEach((x, i) => {
    b.cyl("detail", TUBE_R + 0.025, TUBE_R + 0.03, 0.04, "#8C94A8", [x, TUBE_Y - 0.01, 0], undefined, 20);
    b.cyl("glow", TUBE_R - 0.012, TUBE_R - 0.012, TUBE_H * 0.62, TUBE_COLORS[i], [x, TUBE_Y + (TUBE_H * 0.62) / 2 + 0.01, 0], undefined, 18);
    b.cyl("glass", TUBE_R, TUBE_R, TUBE_H, "#dff3ff", [x, TUBE_Y + TUBE_H / 2, 0], undefined, 20);
    b.cyl("solid", TUBE_R + 0.02, TUBE_R + 0.02, 0.06, "#8C94A8", [x, TUBE_Y + TUBE_H + 0.03, 0], undefined, 20);
  });
  b.box("detail", [1.1, 0.04, 0.06], "#8C94A8", [0, TUBE_Y + TUBE_H + 0.1, -0.05]);
}

function microscopeBench(b: Builder): void {
  b.at(0, 0, -0.3, 0, () => {
    b.rbox("solid", [1.3, 0.06, 0.62], 0.02, "#EEF0F4", [0, 0.74, 0]);
    for (const x of [-0.58, 0.58]) b.box("detail", [0.06, 0.72, 0.56], "#8C94A8", [x, 0.36, 0]);
    // The microscope.
    b.rbox("detail", [0.26, 0.05, 0.3], 0.02, "#3A3F55", [0, 0.795, 0.02]);
    b.box("detail", [0.07, 0.36, 0.07], "#EEF0F4", [0, 0.98, -0.08], [-0.15, 0, 0]);
    b.box("detail", [0.18, 0.025, 0.16], "#3A3F55", [0, 0.88, 0.06]);
    b.cyl("detail", 0.05, 0.045, 0.22, "#EEF0F4", [0, 1.12, 0.03], [0.5, 0, 0], 14);
    b.cyl("detail", 0.035, 0.035, 0.08, "#3A3F55", [0, 1.22, -0.03], [0.5, 0, 0], 12);
    b.cyl("detail", 0.025, 0.02, 0.1, "#8C94A8", [0, 0.98, 0.07], undefined, 10);
    // Slides and a little screen.
    b.box("detail", [0.12, 0.006, 0.05], "#cfe9ff", [0.35, 0.775, 0.12], [0, 0.2, 0]);
    b.box("detail", [0.12, 0.006, 0.05], "#ffd0f0", [0.38, 0.775, 0.02], [0, -0.1, 0]);
    b.rbox("detail", [0.36, 0.24, 0.03], 0.02, DARK, [-0.4, 0.92, -0.12], [-0.2, 0.3, 0]);
    b.plane("glow", 0.3, 0.18, "#1f5f7a", [-0.395, 0.925, -0.103], [-0.2, 0.3, 0]);
  });
}

/** The pedestal under a turning hologram (the hologram itself turns in LabsLive). */
function globeStand(b: Builder, color: string, height: number): void {
  b.cyl("solid", 0.18, 0.28, height, "#EEF0F4", [0, height / 2, 0]);
  b.cyl("glow", 0.22, 0.22, 0.02, color, [0, height + 0.01, 0], undefined, 20);
}

export function addLabs(b: Builder): void {
  piecesOf("ops", "wall-map").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => wallMap(b)));
  statusPanels().forEach((p, i) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => statusPanel(b, 60 + i)));
  piecesOf("science", "tubes").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => tubeRack(b)));
  piecesOf("science", "microscope").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => microscopeBench(b)));
  piecesOf("science", "globe").forEach((p) => b.at(p.pos[0], 0, p.pos[1], 0, () => globeStand(b, "#7fd0ff", 0.7)));

  const ops = roomOf("ops");
  const sci = roomOf("science");
  const comms = roomOf("comms");
  addPlant(b, ops.x + 0.55, ops.z + ops.d - 0.6);
  addCrate(b, ops.x + ops.w - 0.55, ops.z + ops.d - 0.65);
  addCrate(b, ops.x + ops.w - 0.55, ops.z + ops.d - 1.25, 0.4, 0, 0.4, "#C98F4F");
  addPlant(b, sci.x + sci.w - 0.55, sci.z + 0.6);
  addPlant(b, sci.x + 0.5, sci.z + sci.d - 0.55, 0.8);
  b.at(comms.x + 0.9, 0, comms.z + comms.d / 2, 0, () => globeStand(b, HOLO, 0.5));
}

export function labsLights(): LightSpec[] {
  const out: LightSpec[] = [];
  const rnd = seeded(13);
  for (const p of piecesOf("ops", "wall-map")) {
    // Routes: dots that light up one after another, like traffic along the line.
    routes().forEach((pts, r) => {
      pts.forEach(([u, v], i) => {
        out.push({
          p: local(p, (u - 0.5) * MAP_W, MAP_Y + MAP_H * (1 - v), 0.065),
          color: r === 1 ? "#ffcf6e" : "#ff8a80",
          size: 0.02,
          mode: "pulse",
          rate: 0.45,
          phase: -i / pts.length + r * 0.3,
        });
      });
    });
    for (const city of MAP_CITIES) {
      out.push({ p: local(p, (city.u - 0.5) * MAP_W, MAP_Y + MAP_H * (1 - city.v), 0.07), color: "#FFCF6E", size: 0.04, mode: "pulse", rate: 0.8, halo: true });
    }
  }
  for (const p of statusPanels()) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const c = rnd();
        out.push({
          p: local(p, 0.18 + col * 0.12, PANEL_Y + 0.55 + row * 0.1, 0.06),
          color: c < 0.6 ? "#3bff7a" : c < 0.85 ? "#ffb020" : "#ff4d4d",
          size: 0.025,
          mode: rnd() < 0.6 ? "blink" : "steady",
          rate: 0.25 + rnd() * 1.2,
          phase: rnd(),
        });
      }
    }
  }
  for (const p of piecesOf("science", "microscope")) {
    out.push({ p: local(p, 0, 0.9, -0.24), color: HOLO, size: 0.03, mode: "pulse", rate: 0.7, halo: true });
    out.push({ p: local(p, 0.12, 0.82, -0.14), color: "#3bff7a", size: 0.015, mode: "blink", rate: 0.9 });
  }
  for (const p of piecesOf("science", "tubes")) {
    TUBE_X.forEach((x, i) => out.push({ p: local(p, x, 0.42, 0.235), color: TUBE_COLORS[i], size: 0.02, mode: "pulse", rate: 0.3 + i * 0.1, phase: i * 0.25 }));
  }
  return out;
}

/* ---------- Moving parts ---------- */

const globeWire = new THREE.IcosahedronGeometry(0.3, 1);
const globeCore = new THREE.SphereGeometry(0.2, 16, 12);
const bubbleGeo = new THREE.SphereGeometry(0.016, 8, 6);
const mapGeo = new THREE.PlaneGeometry(MAP_W, MAP_H);
const BUBBLES_PER_TUBE = 5;

function Globe({ at, color, height }: { at: [number, number]; color: string; height: number }) {
  const g = useRef<THREE.Group>(null);
  const mats = useMemo(
    () => ({
      wire: new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.75, toneMapped: false }),
      core: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false, toneMapped: false }),
    }),
    [color],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useFrame((_, dt) => {
    if (g.current) g.current.rotation.y += Math.min(dt, 0.1) * 0.6;
  });
  return (
    <group ref={g} position={[at[0], height + 0.42, at[1]]}>
      <mesh geometry={globeWire} material={mats.wire} />
      <mesh geometry={globeCore} material={mats.core} />
    </group>
  );
}

/** Ops wall map, the science and comms holograms, and bubbles rising in the specimen tubes. */
export function LabsLive() {
  const map = useMemo(() => new THREE.MeshBasicMaterial({ map: opsMapTexture(), toneMapped: false }), []);
  const bubbles = useRef<THREE.InstancedMesh>(null);
  const bubbleMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.75, toneMapped: false }),
    [],
  );
  const tubes = useMemo(() => piecesOf("science", "tubes"), []);
  const count = tubes.length * TUBE_X.length * BUBBLES_PER_TUBE;
  const o = useMemo(() => new THREE.Object3D(), []);
  useEffect(
    () => () => {
      map.dispose();
      bubbleMat.dispose();
    },
    [map, bubbleMat],
  );

  useFrame(({ clock }) => {
    const m = bubbles.current;
    if (!m) return;
    const t = clock.elapsedTime;
    let i = 0;
    for (let r = 0; r < tubes.length; r++) {
      const p = tubes[r];
      const sn = Math.sin(p.facing);
      const cs = Math.cos(p.facing);
      for (let k = 0; k < TUBE_X.length; k++) {
        const x = TUBE_X[k];
        for (let n = 0; n < BUBBLES_PER_TUBE; n++) {
          const rise = (t * (0.18 + k * 0.03) + n / BUBBLES_PER_TUBE + k * 0.37) % 1;
          const lx = x + Math.sin(t * 6 + n * 2 + k) * 0.025;
          const lz = Math.cos(n * 2.1) * 0.03;
          o.position.set(p.pos[0] + lx * cs + lz * sn, TUBE_Y + 0.04 + rise * TUBE_H * 0.58, p.pos[1] - lx * sn + lz * cs);
          o.scale.setScalar(0.6 + rise * 0.8);
          o.updateMatrix();
          m.setMatrixAt(i++, o.matrix);
        }
      }
    }
    m.instanceMatrix.needsUpdate = true;
  });

  const comms = roomOf("comms");
  return (
    <group>
      {piecesOf("ops", "wall-map").map((p) => (
        <mesh key={p.pos.join()} geometry={mapGeo} material={map} position={local(p, 0, MAP_Y + MAP_H / 2, 0.053)} rotation={[0, p.facing, 0]} />
      ))}
      {piecesOf("science", "globe").map((p) => (
        <Globe key={p.pos.join()} at={p.pos} color="#7fd0ff" height={0.7} />
      ))}
      <Globe at={[comms.x + 0.9, comms.z + comms.d / 2]} color={HOLO} height={0.5} />
      {count > 0 && <instancedMesh ref={bubbles} args={[bubbleGeo, bubbleMat, count]} frustumCulled={false} />}
    </group>
  );
}
