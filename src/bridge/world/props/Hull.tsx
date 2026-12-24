import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CORRIDOR_HALF, FLAT, SHIP_MAX_X, SPINE_X0, SPINE_X1, corridorWalls, isBow, roomOf } from "./plan";
import { ROOMS } from "../layout";
import { seeded } from "../textures";
import { Builder, type LightSpec } from "./kit";

const HULL_TOP = "#9AA3B8";
const HULL_SIDE = "#2C3350";
const KEEL = "#232942";
const TRIM = "#E8B54A";
const SEAM = "#1b2036";
const WINDOW_ON = ["#FFE7A8", "#FFF4D6", "#CFE9FF"];
const WINDOW_OFF = "#3a4262";

/** How far the hull reaches past the rooms. */
const MARGIN = 0.45;
/** The hull is never narrower than this either side of the spine. */
const MIN_REACH = Math.max(
  CORRIDOR_HALF,
  ...ROOMS.filter((r) => r.x <= SPINE_X0 && r.x + r.w >= SPINE_X0 - 5).map((r) => Math.max(-r.z, r.z + r.d)),
);

export const HULL_WEST = Math.min(...ROOMS.map((r) => r.x)) - 0.5;
export const BOW_START = Math.max(...ROOMS.filter((r) => !isBow(r)).map((r) => r.x + r.w)) + 0.4;
export const BOW_TIP = SHIP_MAX_X + 1.2;

type Band = { a: number; b: number; e: number };

/**
 * The hull's reach from the spine on one side (-1 north, 1 south), as bands along x from the
 * stern to where the bow begins. Narrow notches between rooms are filled in.
 */
function profile(side: -1 | 1): Band[] {
  const xs = new Set<number>([HULL_WEST, BOW_START, SPINE_X0, SPINE_X1]);
  ROOMS.forEach((r) => {
    xs.add(r.x);
    xs.add(r.x + r.w);
  });
  const cuts = [...xs].filter((x) => x >= HULL_WEST && x <= BOW_START).sort((p, q) => p - q);
  let bands: Band[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    let reach = MIN_REACH;
    for (const r of ROOMS) {
      if (isBow(r) || r.x >= b || r.x + r.w <= a) continue;
      reach = Math.max(reach, side < 0 ? -r.z : r.z + r.d);
    }
    bands.push({ a, b, e: reach + MARGIN });
  }
  // Fill notches under 2.6 m between two wider bands, then merge equal neighbours.
  for (let pass = 0; pass < 3; pass++) {
    bands = bands.map((band, i) => {
      const l = bands[i - 1];
      const r = bands[i + 1];
      if (l && r && band.b - band.a < 2.6 && band.e < l.e && band.e < r.e) return { ...band, e: Math.min(l.e, r.e) };
      return band;
    });
  }
  const merged: Band[] = [];
  for (const band of bands) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.e - band.e) < 1e-6) last.b = band.b;
    else merged.push({ ...band });
  }
  return merged;
}

export const NORTH = profile(-1);
export const SOUTH = profile(1);

/** Length of each step between bands of different reach, taken from the narrower band. */
const STEP = 1.4;

/** Hull outline in plan (shape y = world z), shrunk by `inset` for the keel below. */
function hullShape(inset: number): THREE.Shape {
  const s = new THREE.Shape();
  const r = 1.2;
  const west = HULL_WEST + inset;
  const bow = BOW_START;
  const tip = BOW_TIP - inset * 1.6;
  const n = NORTH.map((band) => ({ ...band, e: band.e - inset }));
  const so = SOUTH.map((band) => ({ ...band, e: band.e - inset }));
  // North side, bow to stern.
  const nEast = n[n.length - 1].e;
  s.moveTo(bow, -nEast);
  for (let i = n.length - 1; i > 0; i--) {
    const here = n[i];
    const next = n[i - 1];
    const x = here.a;
    if (next.e < here.e) {
      s.lineTo(x, -here.e);
      s.bezierCurveTo(x - STEP / 2, -here.e, x - STEP / 2, -next.e, x - STEP, -next.e);
    } else {
      s.lineTo(x + STEP, -here.e);
      s.bezierCurveTo(x + STEP / 2, -here.e, x + STEP / 2, -next.e, x, -next.e);
    }
  }
  s.lineTo(west + r, -n[0].e);
  s.quadraticCurveTo(west, -n[0].e, west, -n[0].e + r);
  s.lineTo(west, so[0].e - r);
  s.quadraticCurveTo(west, so[0].e, west + r, so[0].e);
  // South side, stern to bow.
  for (let i = 0; i + 1 < so.length; i++) {
    const here = so[i];
    const next = so[i + 1];
    const x = here.b;
    if (next.e < here.e) {
      s.lineTo(x, here.e);
      s.bezierCurveTo(x + STEP / 2, here.e, x + STEP / 2, next.e, x + STEP, next.e);
    } else {
      s.lineTo(x - STEP, here.e);
      s.bezierCurveTo(x - STEP / 2, here.e, x - STEP / 2, next.e, x, next.e);
    }
  }
  const sEast = so[so.length - 1].e;
  s.lineTo(bow, sEast);
  s.bezierCurveTo(bow + (tip - bow) * 0.75, sEast, tip, sEast * 0.45, tip, 0);
  s.bezierCurveTo(tip, -nEast * 0.45, bow + (tip - bow) * 0.75, -nEast, bow, -nEast);
  return s;
}

/** Straight runs of hull side, for windows and trim: [x0, x1, z] (z signed). */
function straightRuns(): [number, number, number][] {
  const out: [number, number, number][] = [];
  const add = (bands: Band[], sign: number) =>
    bands.forEach((band, i) => {
      const l = bands[i - 1];
      const r = bands[i + 1];
      const a = band.a + (l ? (l.e > band.e ? STEP : 0) : 1.3);
      const b = band.b - (r ? (r.e > band.e ? STEP : 0) : 0);
      if (b - a > 0.8) out.push([a + 0.3, b - 0.3, sign * band.e]);
    });
  add(NORTH, -1);
  add(SOUTH, 1);
  return out;
}

/** Top of the upper hull and the bottom of the keel, in world y. */
export const HULL_TOP_Y = -0.1;
export const KEEL_BOTTOM_Y = -1.27;

export function addHull(b: Builder): void {
  const upper = new THREE.ExtrudeGeometry(hullShape(0), {
    depth: 0.45,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.12,
    bevelSegments: 3,
    curveSegments: 10,
  });
  b.add("detail", upper, [HULL_TOP, HULL_SIDE], [0, -0.22, 0], FLAT);
  upper.dispose();
  const keel = new THREE.ExtrudeGeometry(hullShape(0.75), {
    depth: 0.4,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 10,
  });
  b.add("detail", keel, [KEEL, KEEL], [0, -0.79, 0], FLAT);
  keel.dispose();

  const rnd = seeded(77);
  for (const [x0, x1, z] of straightRuns()) {
    const sign = Math.sign(z);
    const face = z + sign * 0.125;
    const yaw = sign > 0 ? 0 : Math.PI;
    const len = x1 - x0;
    // A gold trim line and panel seams on the side.
    b.plane("glow", len, 0.035, TRIM, [(x0 + x1) / 2, -0.27, face], [0, yaw, 0]);
    for (let x = x0 + 1.1; x < x1; x += 2.2) b.plane("detail", 0.025, 0.36, SEAM, [x, -0.48, face + sign * 0.002], [0, yaw, 0]);
    // A row of lit windows on the hull and a sparser one on the keel.
    for (let x = x0 + 0.3; x < x1 - 0.2; x += 0.5) {
      const lit = rnd() < 0.78;
      b.plane("lamp", 0.22, 0.09, lit ? WINDOW_ON[Math.floor(rnd() * 3)] : WINDOW_OFF, [x, -0.47, face + sign * 0.003], [0, yaw, 0]);
    }
    const keelFace = z - sign * 0.75 + sign * 0.085;
    for (let x = x0 + 1.2; x < x1 - 0.8; x += 0.8) {
      if (rnd() < 0.7) b.plane("lamp", 0.16, 0.07, WINDOW_ON[Math.floor(rnd() * 3)], [x, -0.98, keelFace + sign * 0.003], [0, yaw, 0]);
    }
  }

  // Deck plating, vents and a mast on open hull beside the corridor (long stretches without rooms).
  for (const seg of corridorWalls()) {
    const len = seg.b[0] - seg.a[0];
    if (len < 3) continue;
    const sign = Math.sign(seg.a[1]);
    const band = (sign < 0 ? NORTH : SOUTH).find((band) => band.a <= seg.a[0] + 0.1 && band.b >= seg.b[0] - 0.1);
    const outer = band ? band.e - 0.15 : CORRIDOR_HALF + 1.2;
    const inner = CORRIDOR_HALF + 0.2;
    const zMid = sign * (inner + outer) / 2;
    const depth = outer - inner;
    for (let x = seg.a[0] + 0.9; x < seg.b[0] - 0.6; x += 1.7) {
      b.rbox("detail", [1.3, 0.06, depth * 0.8], 0.02, "#7F889E", [x + 0.65, HULL_TOP_Y + 0.03, zMid]);
      for (let k = -2; k <= 2; k++) b.box("detail", [1.0, 0.02, 0.04], SEAM, [x + 0.65, HULL_TOP_Y + 0.07, zMid + k * depth * 0.14]);
    }
    const mx = seg.b[0] - 0.5;
    b.cyl("solid", 0.04, 0.06, 1.1, "#C7CDD9", [mx, HULL_TOP_Y + 0.55, zMid]);
    b.sphere("detail", 0.09, "#C7CDD9", [mx, HULL_TOP_Y + 1.1, zMid]);
  }

  // Engines at the stern, on short pylons, with a thruster block between them.
  for (const z of ENGINE_Z) {
    b.at(ENGINE_X, ENGINE_Y, z, 0, () => {
      b.add("detail", ENGINE_BODY, "#E9ECF3", [0, 0, 0], [0, 0, Math.PI / 2]);
      b.cyl("glow", 0.575, 0.575, 0.16, "#6FE7FF", [0.1, 0, 0], [0, 0, Math.PI / 2], 24);
      b.cyl("detail", 0.5, 0.6, 0.3, "#3A4160", [-1.55, 0, 0], [0, 0, Math.PI / 2], 24);
      b.box("detail", [1.6, 0.14, 0.5], HULL_SIDE, [1.2, 0.05, -Math.sign(z) * 0.45]);
      b.plane("glow", 1.8, 0.04, TRIM, [0, 0.3, 0], [-Math.PI / 2, 0, 0]);
    });
  }
  b.rbox("detail", [1.0, 0.5, 1.6], 0.12, "#3A4160", [HULL_WEST - 0.2, -0.45, 0]);
  b.plane("glow", 0.06, 0.24, "#ff9a5a", [HULL_WEST - 0.71, -0.45, 0], [0, -Math.PI / 2, 0]);
}

const ENGINE_BODY = new THREE.CapsuleGeometry(0.55, 2.2, 6, 16);
export const ENGINE_X = HULL_WEST - 0.9;
export const ENGINE_Y = -0.4;
export const ENGINE_Z = [-1, 1].map((s) => s * Math.max(1.6, NORTH[0].e - 0.9));
/** Where the exhausts glow: the stern end of each engine. */
export const EXHAUST_X = ENGINE_X - 1.75;
const PLUME_LEN = 1.6;
/** The plume stretches up to this much at the top of its pulse. */
const PLUME_STRETCH = 1.15;
const PLUME_X = EXHAUST_X - 0.55;
/** The furthest point aft anything is drawn: the plume tips at full stretch. */
export const STERN_X = PLUME_X - (PLUME_LEN / 2) * PLUME_STRETCH;

/** Running lights: red to port (north), green to starboard (south), white strobes fore and aft. */
export function hullLights(): LightSpec[] {
  const nE = NORTH[NORTH.length - 1].e + 0.13;
  const sE = SOUTH[SOUTH.length - 1].e + 0.13;
  const lights: LightSpec[] = [
    { p: [BOW_START - 0.4, -0.12, -nE], color: "#ff3b3b", size: 0.09, mode: "pulse", rate: 0.5, halo: true },
    { p: [BOW_START - 0.4, -0.12, sE], color: "#3bff7a", size: 0.09, mode: "pulse", rate: 0.5, phase: 0.5, halo: true },
    { p: [HULL_WEST + 0.4, -0.12, -NORTH[0].e - 0.13], color: "#ff3b3b", size: 0.08, mode: "pulse", rate: 0.5, halo: true },
    { p: [HULL_WEST + 0.4, -0.12, SOUTH[0].e + 0.13], color: "#3bff7a", size: 0.08, mode: "pulse", rate: 0.5, phase: 0.5, halo: true },
    { p: [BOW_TIP + 0.1, -0.2, 0], color: "#ffffff", size: 0.1, mode: "strobe", rate: 0.7, halo: true },
    ...ENGINE_Z.map((z, i): LightSpec => ({ p: [EXHAUST_X + 0.6, ENGINE_Y + 0.6, z], color: "#ffffff", size: 0.07, mode: "strobe", rate: 0.7, phase: 0.35 + i * 0.1, halo: true })),
  ];
  // Amber markers along the hull edge.
  for (const [x0, x1, z] of straightRuns()) {
    for (let x = x0 + 1.5; x < x1 - 1; x += 4.5) {
      lights.push({ p: [x, -0.08, z + Math.sign(z) * 0.06], color: "#ffb020", size: 0.045, mode: "blink", rate: 0.4, phase: (x * 0.13) % 1 });
    }
  }
  lights.push({ p: [corridorMast()[0], HULL_TOP_Y + 1.22, corridorMast()[1]], color: "#ff4040", size: 0.06, mode: "blink", rate: 0.6, halo: true });
  return lights;
}

function corridorMast(): [number, number] {
  for (const seg of corridorWalls()) {
    if (seg.b[0] - seg.a[0] < 3) continue;
    const sign = Math.sign(seg.a[1]);
    const band = (sign < 0 ? NORTH : SOUTH).find((band) => band.a <= seg.a[0] + 0.1 && band.b >= seg.b[0] - 0.1);
    const outer = band ? band.e - 0.15 : CORRIDOR_HALF + 1.2;
    return [seg.b[0] - 0.5, (sign * (CORRIDOR_HALF + 0.2 + outer)) / 2];
  }
  return [roomOf("comms").x, 0];
}

const plumeGeo = new THREE.ConeGeometry(0.42, PLUME_LEN, 20, 1, true);
const glowGeo = new THREE.SphereGeometry(0.44, 20, 12);

/** The engines' soft pulse: the exhaust glows and a faint plume behind each. */
export function EngineGlow({ night }: { night: boolean }) {
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: "#8fd8ff", transparent: true, opacity: 0.85, toneMapped: false }), []);
  const plume = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#6FE7FF",
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const plumes = useRef<THREE.Group>(null);
  useEffect(
    () => () => {
      glow.dispose();
      plume.dispose();
    },
    [glow, plume],
  );
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const k = 0.5 + 0.5 * Math.sin(t * 2.2);
    glow.opacity = 0.7 + k * 0.25;
    plume.opacity = (night ? 0.32 : 0.22) + k * 0.12;
    const g = plumes.current;
    if (g) for (let i = 0; i < g.children.length; i++) g.children[i].scale.set(1, PLUME_STRETCH - 0.3 + k * 0.3, 1);
  });
  return (
    <group>
      {ENGINE_Z.map((z) => (
        <mesh key={z} geometry={glowGeo} material={glow} position={[EXHAUST_X + 0.12, ENGINE_Y, z]} scale={[0.6, 1, 1]} />
      ))}
      <group ref={plumes}>
        {ENGINE_Z.map((z) => (
          <mesh key={z} geometry={plumeGeo} material={plume} position={[PLUME_X, ENGINE_Y, z]} rotation={[0, 0, Math.PI / 2]} />
        ))}
      </group>
    </group>
  );
}
