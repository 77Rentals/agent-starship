import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { glowTexture, nebulaTexture, planetTexture, seeded } from "../textures";
import { FLYBY_CROSSING, flyby, type Flyby } from "./logic";

/** Stars live in a box this long along x and wrap round as the ship flies toward +x. */
const SPAN = 300;

/** Shifts every vertex along -x by uShift, wrapping inside SPAN: the warp drift, done on the GPU. */
function warp<T extends THREE.Material>(mat: T, shift: { value: number }): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShift = shift;
    shader.vertexShader = `uniform float uShift;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>\ntransformed.x = mod(transformed.x - uShift + ${SPAN / 2}.0, ${SPAN}.0) - ${SPAN / 2}.0;`,
    );
  };
  mat.customProgramCacheKey = () => "warp";
  return mat;
}

function starLayer(count: number, seed: number): THREE.BufferGeometry {
  const rnd = seeded(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * SPAN;
    pos[i * 3 + 1] = -8 - rnd() * 60;
    pos[i * 3 + 2] = (rnd() - 0.5) * SPAN;
    c.setHSL(0.55 + rnd() * 0.15, 0.5, 0.75 + rnd() * 0.25);
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Faint streaks, bright at the head, that slip past faster than the stars. */
function streakLayer(count: number): THREE.BufferGeometry {
  const rnd = seeded(9);
  const pos = new Float32Array(count * 6);
  const col = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const x = (rnd() - 0.5) * SPAN;
    const y = -10 - rnd() * 40;
    const z = (rnd() - 0.5) * SPAN * 0.6;
    const len = 2 + rnd() * 4;
    pos.set([x, y, z, x + len, y, z], i * 6);
    const k = 0.35 + rnd() * 0.4;
    col.set([0.7 * k, 0.85 * k, k, 0, 0, 0], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** The three still nebula clouds far below, in one mesh. */
function cloudLayer(): THREE.BufferGeometry {
  const parts: [number, number, number, number, string][] = [
    [-30, -40, -25, 70, "#5b3fb0"],
    [35, -45, 20, 80, "#1f5fa8"],
    [5, -50, -55, 60, "#7a2f7a"],
  ];
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  parts.forEach(([x, y, z, s, color], i) => {
    c.set(color);
    const h = s / 2;
    pos.push(x - h, y, z - h, x + h, y, z - h, x + h, y, z + h, x - h, y, z + h);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let k = 0; k < 4; k++) col.push(c.r * 0.35, c.g * 0.35, c.b * 0.35);
    const o = i * 4;
    index.push(o, o + 2, o + 1, o, o + 3, o + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

const RIGHT = new THREE.Vector3();
const UP = new THREE.Vector3();
const FORWARD = new THREE.Vector3();
const AHEAD = new THREE.Vector3(1, 0, 0);

/**
 * A planet or nebula drifting past now and then, timed by the wall clock (flyby() in logic.ts)
 * so every screen shows the same sky. It hangs far behind the ship in camera space and crosses
 * the frame against the ship's heading.
 */
function Flyby() {
  const mesh = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false }),
    [],
  );
  const state = useRef<{ checked: number; pass: Flyby | null; start: number }>({ checked: -Infinity, pass: null, start: 0 });
  useEffect(() => () => mat.dispose(), [mat]);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const now = Date.now() / 1000;
    const s = state.current;
    if (now - s.checked > 1) {
      s.checked = now;
      const f = flyby(now);
      if (f && (!s.pass || s.pass.kind !== f.kind || s.pass.variant !== f.variant)) {
        mat.map = f.kind === "planet" ? planetTexture(f.variant) : nebulaTexture(f.variant);
        mat.blending = f.kind === "planet" ? THREE.NormalBlending : THREE.AdditiveBlending;
        mat.needsUpdate = true;
      }
      s.pass = f;
      if (f) s.start = now - f.progress * FLYBY_CROSSING;
    }
    const f = s.pass;
    m.visible = Boolean(f);
    if (!f) return;
    const progress = Math.min(1, Math.max(0, (now - s.start) / FLYBY_CROSSING));
    const w = (camera.right - camera.left) / 2 / camera.zoom;
    const h = (camera.top - camera.bottom) / 2 / camera.zoom;
    RIGHT.set(1, 0, 0).applyQuaternion(camera.quaternion);
    UP.set(0, 1, 0).applyQuaternion(camera.quaternion);
    FORWARD.set(0, 0, -1).applyQuaternion(camera.quaternion);
    // The ship's heading on screen, and the direction across it.
    let dx = AHEAD.dot(RIGHT);
    let dy = AHEAD.dot(UP);
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    const nx = -dy * f.side;
    const ny = dx * f.side;
    const size = (f.kind === "planet" ? 0.55 : 1.1) * Math.min(w, h);
    const reach = Math.abs(dx) * w + Math.abs(dy) * h + size;
    const off = (Math.abs(nx) * w + Math.abs(ny) * h) * 0.6;
    const along = (1 - progress * 2) * reach;
    const sx = dx * along + nx * off;
    const sy = dy * along + ny * off;
    m.position.copy(camera.position).addScaledVector(FORWARD, camera.far * 0.85).addScaledVector(RIGHT, sx).addScaledVector(UP, sy);
    m.quaternion.copy(camera.quaternion);
    m.scale.setScalar(size * 2);
    mat.opacity = f.kind === "planet" ? 1 : 0.85;
  });

  return (
    <mesh ref={mesh} material={mat} visible={false} frustumCulled={false} renderOrder={-1}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}

/** Deep space: stars drifting past at warp, faint streaks, still clouds and the odd flyby. */
export default function Space({ night }: { night: boolean }) {
  const layers = useMemo(() => [starLayer(1400, 42), starLayer(260, 43)], []);
  const streaks = useMemo(() => streakLayer(70), []);
  const clouds = useMemo(() => cloudLayer(), []);
  const shifts = useMemo(() => [{ value: 0 }, { value: 0 }, { value: 0 }], []);
  const mats = useMemo(
    () => ({
      far: warp(
        new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }),
        shifts[0],
      ),
      near: warp(
        new THREE.PointsMaterial({ size: 2.8, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }),
        shifts[1],
      ),
      streak: warp(
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
        shifts[2],
      ),
      cloud: new THREE.MeshBasicMaterial({
        map: glowTexture(),
        vertexColors: true,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    }),
    [shifts],
  );
  useEffect(
    () => () => {
      layers.forEach((g) => g.dispose());
      streaks.dispose();
      clouds.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    },
    [layers, streaks, clouds, mats],
  );

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    shifts[0].value = (t * 1.2) % SPAN;
    shifts[1].value = (t * 2.4) % SPAN;
    shifts[2].value = (t * 9) % SPAN;
    mats.near.opacity = 0.65 + Math.sin(t * 1.7) * 0.3;
    mats.streak.opacity = night ? 0.9 : 0.6;
  });

  return (
    <group>
      <points geometry={layers[0]} material={mats.far} frustumCulled={false} />
      <points geometry={layers[1]} material={mats.near} frustumCulled={false} />
      <lineSegments geometry={streaks} material={mats.streak} frustumCulled={false} />
      <mesh geometry={clouds} material={mats.cloud} />
      <Flyby />
    </group>
  );
}
