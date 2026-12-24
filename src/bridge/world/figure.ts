import * as THREE from "three";
import { Builder } from "./props/kit";
import { looksFor, type RoleProp } from "./looks";

/*
 * Crew figures, baked like the ship: each moving part (a leg, an arm, the upper body, the head)
 * is one merged mesh with its colours per vertex, so a figure costs six draw calls and every
 * figure shares the same two materials. Geometry is cached per colour combination.
 */

export const DIVISION_COLORS: Record<string, string> = {
  command: "#E8B54A",
  operations: "#D9534F",
  science: "#4FA3E0",
};
const SKIN = ["#F3D4B5", "#DDAA80", "#A8714C", "#6E4631"];
const HAIR = ["#3B2A20", "#1E1A18", "#7A4E2D", "#C59A5B", "#5A5A66"];
const CAPS = ["#2B3047", "#E68A5C", "#F6F3EC"];
const TROUSERS = "#2B3047";
const SHOES = "#1D2133";
const EYE = "#16161c";
const DARK = "#2A3048";
const SCREEN = "#9fe3ff";

/** Joint heights in the figure's own units (the figure is drawn at TOY_SCALE). */
export const HIP_Y = 0.39;
export const LEG_Y = 0.34;
export const LEG_X = 0.088;
export const SHOULDER_Y = 0.69 - HIP_Y;
export const SHOULDER_X = 0.225;
export const HEAD_Y = 0.98 - HIP_Y;

const plastic = (emissive: number) =>
  new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.4,
    clearcoat: 0.8,
    clearcoatRoughness: 0.25,
    emissive: new THREE.Color("#ffffff"),
    emissiveIntensity: emissive,
  });

/** Shared by every figure; hovering swaps to the second one. */
export const FIGURE_MATERIAL = plastic(0);
export const FIGURE_HOVER = plastic(0.14);

const G = {
  leg: new THREE.CapsuleGeometry(0.075, 0.17, 4, 10),
  shoe: new THREE.SphereGeometry(0.08, 12, 8),
  hip: new THREE.SphereGeometry(0.175, 16, 10),
  torso: new THREE.CapsuleGeometry(0.18, 0.14, 6, 16),
  collar: new THREE.TorusGeometry(0.1, 0.024, 6, 18),
  arm: new THREE.CapsuleGeometry(0.056, 0.14, 4, 10),
  hand: new THREE.SphereGeometry(0.07, 12, 8),
  head: new THREE.SphereGeometry(0.215, 24, 16),
  dome: new THREE.SphereGeometry(0.228, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  crown: new THREE.SphereGeometry(0.236, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  ball: new THREE.SphereGeometry(1, 12, 8),
  eye: new THREE.SphereGeometry(0.027, 8, 6),
  rim: new THREE.TorusGeometry(0.048, 0.009, 6, 20),
  smile: new THREE.TorusGeometry(0.03, 0.008, 6, 12, Math.PI),
  lidLine: new THREE.TorusGeometry(0.022, 0.006, 4, 10, Math.PI),
  rod: new THREE.CylinderGeometry(1, 1, 1, 8),
  disc: new THREE.CylinderGeometry(1, 1, 1, 20),
  box: new THREE.BoxGeometry(1, 1, 1),
  ponytail: new THREE.CapsuleGeometry(0.055, 0.15, 4, 10),
  handle: new THREE.TorusGeometry(0.028, 0.009, 6, 12),
  badge: new THREE.CylinderGeometry(0.038, 0.038, 0.012, 14),
};

type V3 = [number, number, number];

function bake(fn: (b: Builder) => void): THREE.BufferGeometry {
  const b = new Builder();
  fn(b);
  const geo = b.build().solid as THREE.BufferGeometry;
  geo.computeBoundingSphere();
  return geo;
}

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, fn: (b: Builder) => void): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = bake(fn);
    cache.set(key, g);
  }
  return g;
}

const ball = (b: Builder, r: number | V3, color: string, pos: V3, rot?: V3) =>
  b.add("solid", G.ball, color, pos, rot, typeof r === "number" ? [r, r, r] : r);
const rod = (b: Builder, r: number, len: number, color: string, pos: V3, rot?: V3) => b.add("solid", G.rod, color, pos, rot, [r, len, r]);
const disc = (b: Builder, r: number, h: number, color: string, pos: V3, rot?: V3, sz = 1) => b.add("solid", G.disc, color, pos, rot, [r, h, r * sz]);
const box = (b: Builder, size: V3, color: string, pos: V3, rot?: V3) => b.add("solid", G.box, color, pos, rot, size);

/** A leg from the hip joint down: trouser leg and shoe. */
export const legGeometry = (): THREE.BufferGeometry =>
  cached("leg", (b) => {
    b.add("solid", G.leg, TROUSERS, [0, -0.16, 0]);
    b.add("solid", G.shoe, SHOES, [0, -0.3, 0.03], undefined, [1, 0.6, 1.35]);
  });

/** Hips, torso, collar and badge, around the hip joint. */
export const bodyGeometry = (division: string): THREE.BufferGeometry =>
  cached(`body:${division}`, (b) => {
    const uniform = DIVISION_COLORS[division] ?? DIVISION_COLORS.science;
    b.add("solid", G.hip, TROUSERS, [0, 0, 0], undefined, [1, 0.62, 0.9]);
    b.add("solid", G.torso, uniform, [0, 0.57 - HIP_Y, 0], undefined, [1, 1, 0.82]);
    b.add("solid", G.collar, DARK, [0, 0.79 - HIP_Y, 0], [Math.PI / 2, 0, 0], [1, 0.82, 1]);
    b.add("solid", G.badge, "#F5CF6A", [0.075, 0.66 - HIP_Y, 0.15], [Math.PI / 2, 0, 0]);
  });

/** An arm from the shoulder: sleeve and hand. */
export const armGeometry = (division: string, skin: number): THREE.BufferGeometry =>
  cached(`arm:${division}:${skin}`, (b) => {
    b.add("solid", G.arm, DIVISION_COLORS[division] ?? DIVISION_COLORS.science, [0, -0.12, 0]);
    b.add("solid", G.hand, SKIN[skin % SKIN.length], [0, -0.26, 0]);
  });

/** Head, face, hair, glasses and cap for a station's look, around the head's centre. */
export const headGeometry = (lookIndex: number): THREE.BufferGeometry => {
  const l = looksFor(lookIndex);
  const cap = CAPS[lookIndex % CAPS.length];
  const key = `head:${l.hair}:${l.skin}:${l.glasses}:${l.cap}:${l.hairColor}:${l.cap ? cap : ""}`;
  return cached(key, (b) => {
    const skin = SKIN[l.skin % SKIN.length];
    const hair = HAIR[l.hairColor % HAIR.length];
    b.add("solid", G.head, skin, [0, 0, 0]);
    for (const s of [-1, 1]) {
      b.add("solid", G.eye, EYE, [s * 0.075, -0.01, 0.198], undefined, [1, 1.25, 0.6]);
      ball(b, 0.009, "#ffffff", [s * 0.066, 0.008, 0.214]);
      ball(b, [0.042, 0.022, 0.014], "#F59A9A", [s * 0.125, -0.062, 0.166], [0, s * 0.55, 0]);
    }
    b.add("solid", G.smile, "#6B2E2E", [0, -0.068, 0.204], [0, 0, Math.PI]);

    if (!l.cap) b.add("solid", G.dome, hair, [0, 0.02, -0.025], [-0.42, 0, 0]);
    if (l.hair === 0 && !l.cap) ball(b, [0.1, 0.05, 0.07], hair, [0.04, 0.2, 0.12], [0.3, 0, -0.3]);
    if (l.hair === 1) {
      ball(b, 0.09, hair, [0, l.cap ? 0.12 : 0.21, -0.17]);
      disc(b, 0.06, 0.03, "#E68A5C", [0, l.cap ? 0.09 : 0.165, -0.15], [-0.7, 0, 0]);
    }
    if (l.hair === 2) {
      b.add("solid", G.dome, hair, [0, -0.025, -0.012], [-Math.PI / 2, 0, 0], [1.04, 1.08, 0.98]);
      if (!l.cap) ball(b, [0.17, 0.06, 0.09], hair, [0, 0.15, 0.12], [0.5, 0, 0]);
    }
    if (l.hair === 3) {
      b.add("solid", G.ponytail, hair, [0, -0.04, -0.27], [0.5, 0, 0]);
      ball(b, 0.036, "#C9A7FF", [0, 0.07, -0.225]);
    }
    if (l.cap) {
      b.add("solid", G.crown, cap, [0, 0.035, -0.01], [-0.22, 0, 0]);
      disc(b, 0.17, 0.022, cap, [0, 0.105, 0.2], [0.22, 0, 0], 0.75);
      ball(b, 0.025, cap, [0, 0.265, -0.05]);
    }
    if (l.glasses) {
      for (const s of [-1, 1]) {
        b.add("solid", G.rim, "#1E1A18", [s * 0.075, -0.01, 0.214], [0, s * 0.3, 0]);
        box(b, [0.012, 0.012, 0.19], "#1E1A18", [s * 0.166, -0.005, 0.115], [0, -s * 0.487, 0]);
      }
      rod(b, 0.008, 0.05, "#1E1A18", [0, -0.005, 0.226], [0, 0, Math.PI / 2]);
    }
  });
};

/** Closed eyelids for a nap, shown over the eyes. */
export const lidsGeometry = (lookIndex: number): THREE.BufferGeometry => {
  const skin = looksFor(lookIndex).skin;
  return cached(`lids:${skin}`, (b) => {
    for (const s of [-1, 1]) {
      ball(b, [0.033, 0.04, 0.022], SKIN[skin % SKIN.length], [s * 0.075, -0.01, 0.203]);
      b.add("solid", G.lidLine, EYE, [s * 0.075, -0.004, 0.222], [0, 0, Math.PI]);
    }
  });
};

/** A mug, its base at the hand. */
export const MUG = bake((b) => {
  disc(b, 0.05, 0.11, "#FFFFFF", [0, 0.03, 0]);
  disc(b, 0.044, 0.006, "#6B3F22", [0, 0.083, 0]);
  b.add("solid", G.handle, "#FFFFFF", [0.055, 0.03, 0]);
});

/** Flat things in one hand are held nearly level, so they read whether the figure faces the camera or not. */
const TILT: V3 = [-0.25, 0, 0];
/** A reader tips the tablet toward the face. */
const READ_TILT: V3 = [-0.6, 0, 0];

/** A slate with a bright case, so it still reads from behind the figure. */
function tablet(b: Builder, w: number, d: number, screen: string, back = DARK, tilt = TILT): void {
  b.frame([0, 0.03, 0.05], tilt, () => {
    box(b, [w, 0.016, d], back, [0, 0, 0]);
    box(b, [w - 0.025, 0.004, d - 0.025], screen, [0, 0.009, 0]);
  });
}

const PROP_GEOMETRY: Record<RoleProp, THREE.BufferGeometry> = {
  tablet: bake((b) => tablet(b, 0.24, 0.17, SCREEN, "#5C8FE6")),
  phone: bake((b) => tablet(b, 0.09, 0.16, "#FFE3F6", "#C9A7FF")),
  calculator: bake((b) =>
    b.frame([0, 0.03, 0.05], TILT, () => {
      box(b, [0.12, 0.024, 0.17], "#E68A5C", [0, 0, 0]);
      box(b, [0.085, 0.005, 0.035], "#BFF2C4", [0, 0.011, -0.05]);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) box(b, [0.022, 0.008, 0.018], i === 2 && j === 2 ? "#E8B54A" : "#E6E8EE", [(i - 1) * 0.03, 0.012, 0.0 + j * 0.03]);
    }),
  ),
  clipboard: bake((b) =>
    b.frame([0, 0.03, 0.06], TILT, () => {
      box(b, [0.17, 0.012, 0.23], "#C98F4F", [0, 0, 0]);
      box(b, [0.145, 0.004, 0.19], "#FFFFFF", [0, 0.008, 0.01]);
      for (let i = 0; i < 4; i++) box(b, [0.1, 0.003, 0.008], "#8C94A8", [-0.01, 0.011, -0.04 + i * 0.035]);
      box(b, [0.07, 0.02, 0.03], "#C0C6D4", [0, 0.012, -0.1]);
    }),
  ),
  magnifier: bake((b) => {
    rod(b, 0.014, 0.11, "#2A3048", [0, 0.04, 0.02]);
    b.add("solid", G.rim, "#F5CF6A", [0, 0.15, 0.02], undefined, [1.1, 1.1, 1.6]);
    disc(b, 0.05, 0.005, "#CFF3FF", [0, 0.15, 0.02], [Math.PI / 2, 0, 0]);
  }),
};

export const propGeometry = (p: RoleProp): THREE.BufferGeometry => PROP_GEOMETRY[p];

/** The tablet a reader holds in both hands, on the upper body in front of the chest. */
export const READING_TABLET = bake((b) =>
  b.frame([0, 0.17 - 0.03, 0.2], [0, 0, 0], () => tablet(b, 0.26, 0.18, SCREEN, DARK, READ_TILT)),
);

/** The away team's hand pad. */
export const PAD = new THREE.BoxGeometry(0.26, 0.018, 0.18);
export const PAD_MATERIAL = new THREE.MeshBasicMaterial({ color: "#9fe3ff", toneMapped: false });

export const RING = new THREE.RingGeometry(0.36, 0.44, 40);
export const RING_FOCUS = new THREE.MeshBasicMaterial({ color: "#F5CF6A", transparent: true, opacity: 0.9, toneMapped: false });
export const RING_HOVER = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, toneMapped: false });
export const HIT = new THREE.CylinderGeometry(0.38, 0.38, 1.25, 10);
/** The click target of a figure lying on a bench: long along local -z from the feet. */
export const HIT_NAP = new THREE.BoxGeometry(0.8, 0.62, 1.45);
export const HIT_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });
