import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { glowTexture } from "../textures";

/*
 * Everything that never moves is baked into a handful of merged meshes, one per material,
 * with the colours stored per vertex. The whole static ship then costs a few draw calls.
 *
 *   solid  lit, casts shadows (walls and the larger furniture)
 *   detail lit, no shadow (floors, hull, small things)
 *   glow   unlit, always bright (accent strips, screens' frames of light)
 *   lamp   unlit, brighter at night (hull windows, corridor floor strips)
 *   glass  lit, see-through
 */
export type BatchKey = "solid" | "detail" | "glow" | "lamp" | "glass";
const KEYS: BatchKey[] = ["solid", "detail", "glow", "lamp", "glass"];

type Color = THREE.ColorRepresentation | THREE.ColorRepresentation[];

const BOX = new THREE.BoxGeometry(1, 1, 1);
const PLANE = new THREE.PlaneGeometry(1, 1);
const SPHERE = new THREE.SphereGeometry(1, 16, 10);
const cylinders = new Map<string, THREE.BufferGeometry>();
const rounded = new Map<string, THREE.BufferGeometry>();

const tmpColor = new THREE.Color();

export class Builder {
  readonly parts: Record<BatchKey, THREE.BufferGeometry[]> = { solid: [], detail: [], glow: [], lamp: [], glass: [] };
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private local = new THREE.Matrix4();
  private euler = new THREE.Euler();
  private quat = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  /** Draw what `fn` adds relative to a point, turned by `yaw` (local +z is the front). */
  at(x: number, y: number, z: number, yaw: number, fn: () => void, scale = 1): void {
    this.frame([x, y, z], [0, yaw, 0], fn, scale);
  }

  /** Like `at`, with a full rotation (radians, XYZ). */
  frame(pos: [number, number, number], rot: [number, number, number], fn: () => void, scale = 1): void {
    this.quat.setFromEuler(this.euler.set(rot[0], rot[1], rot[2]));
    const m = new THREE.Matrix4().compose(this.v.set(pos[0], pos[1], pos[2]), this.quat, this.s.set(scale, scale, scale));
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m));
    fn();
    this.stack.pop();
  }

  /**
   * Adds a geometry at a local position, rotation (radians, XYZ) and scale. A colour list
   * paints the geometry's groups in order (for an extrusion: caps, then sides).
   */
  add(
    key: BatchKey,
    geo: THREE.BufferGeometry,
    color: Color,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    this.quat.setFromEuler(this.euler.set(rot[0], rot[1], rot[2]));
    this.local.compose(this.v.set(pos[0], pos[1], pos[2]), this.quat, this.s.set(scale[0], scale[1], scale[2]));
    g.applyMatrix4(this.local.premultiply(this.stack[this.stack.length - 1]));
    const count = g.attributes.position.count;
    const cols = new Float32Array(count * 3);
    const list = Array.isArray(color) ? color : [color];
    const paint = (from: number, to: number, c: THREE.ColorRepresentation) => {
      tmpColor.set(c);
      for (let i = from; i < to; i++) {
        cols[i * 3] = tmpColor.r;
        cols[i * 3 + 1] = tmpColor.g;
        cols[i * 3 + 2] = tmpColor.b;
      }
    };
    if (list.length > 1 && g.groups.length) {
      for (const grp of g.groups) paint(grp.start, Math.min(count, grp.start + grp.count), list[grp.materialIndex ?? 0] ?? list[0]);
    } else paint(0, count, list[0]);
    g.clearGroups();
    g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    this.parts[key].push(g);
  }

  box(key: BatchKey, size: [number, number, number], color: Color, pos: [number, number, number], rot?: [number, number, number]): void {
    this.add(key, BOX, color, pos, rot, size);
  }

  /** A box with rounded edges (size in metres, corner radius r). */
  rbox(key: BatchKey, size: [number, number, number], r: number, color: Color, pos: [number, number, number], rot?: [number, number, number]): void {
    const k = `${size.join(",")}:${r}`;
    let g = rounded.get(k);
    if (!g) {
      g = new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(r, Math.min(...size) / 2 - 1e-3));
      rounded.set(k, g);
    }
    this.add(key, g, color, pos, rot);
  }

  cyl(
    key: BatchKey,
    rTop: number,
    rBottom: number,
    h: number,
    color: Color,
    pos: [number, number, number],
    rot?: [number, number, number],
    segments = 16,
  ): void {
    const k = `${rTop}:${rBottom}:${segments}`;
    let g = cylinders.get(k);
    if (!g) {
      g = new THREE.CylinderGeometry(rTop, rBottom, 1, segments);
      cylinders.set(k, g);
    }
    this.add(key, g, color, pos, rot, [1, h, 1]);
  }

  sphere(key: BatchKey, r: number | [number, number, number], color: Color, pos: [number, number, number]): void {
    this.add(key, SPHERE, color, pos, undefined, typeof r === "number" ? [r, r, r] : r);
  }

  /** A flat rectangle; by default facing +z (rotate to lay it down or turn it). */
  plane(key: BatchKey, w: number, h: number, color: Color, pos: [number, number, number], rot?: [number, number, number]): void {
    this.add(key, PLANE, color, pos, rot, [w, h, 1]);
  }

  build(): Record<BatchKey, THREE.BufferGeometry | null> {
    const out = {} as Record<BatchKey, THREE.BufferGeometry | null>;
    for (const k of KEYS) {
      const list = this.parts[k];
      out[k] = list.length ? mergeGeometries(list, false) : null;
      list.forEach((g) => g.dispose());
      list.length = 0;
    }
    return out;
  }
}

/** Shared materials for the baked batches. `lamp` gets brighter at night (see setNight). */
export const BATCH_MATERIALS: Record<BatchKey, THREE.Material> = {
  solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 }),
  detail: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  lamp: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  glass: new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  }),
};

const LAMP_DAY = new THREE.Color(0.78, 0.78, 0.78);
const LAMP_NIGHT = new THREE.Color(1.25, 1.25, 1.25);

export function setNight(night: boolean): void {
  (BATCH_MATERIALS.lamp as THREE.MeshBasicMaterial).color.copy(night ? LAMP_NIGHT : LAMP_DAY);
}

/** The baked meshes. Geometry is disposed when the ship unmounts. */
export function Batches({ batches }: { batches: Record<BatchKey, THREE.BufferGeometry | null> }) {
  useEffect(
    () => () => {
      Object.values(batches).forEach((g) => g?.dispose());
    },
    [batches],
  );
  return (
    <group>
      {batches.solid && <mesh geometry={batches.solid} material={BATCH_MATERIALS.solid} castShadow receiveShadow />}
      {batches.detail && <mesh geometry={batches.detail} material={BATCH_MATERIALS.detail} receiveShadow />}
      {batches.glow && <mesh geometry={batches.glow} material={BATCH_MATERIALS.glow} />}
      {batches.lamp && <mesh geometry={batches.lamp} material={BATCH_MATERIALS.lamp} />}
      {batches.glass && <mesh geometry={batches.glass} material={BATCH_MATERIALS.glass} renderOrder={2} />}
    </group>
  );
}

/* ---------- Little lights: one instanced mesh for every blinking dot on board ---------- */

export type LightMode = "steady" | "blink" | "pulse" | "strobe" | "flicker";

export type LightSpec = {
  p: [number, number, number];
  color: string;
  /** Radius in metres. */
  size?: number;
  mode?: LightMode;
  /** Cycles per second. */
  rate?: number;
  /** 0..1 offset into the cycle. */
  phase?: number;
  /** Adds a soft glow around it that always faces the camera. */
  halo?: boolean;
};

const DOT = new THREE.SphereGeometry(1, 8, 6);

function level(mode: LightMode, t: number, rate: number, phase: number): number {
  const c = t * rate + phase;
  const f = c - Math.floor(c);
  switch (mode) {
    case "steady":
      return 1;
    case "blink":
      return f < 0.5 ? 1 : 0.12;
    case "pulse":
      return 0.5 + 0.5 * Math.sin(c * Math.PI * 2);
    case "strobe":
      return f < 0.06 || (f > 0.14 && f < 0.2) ? 1 : 0.04;
    case "flicker":
      return Math.sin(c * 17.3) * Math.sin(c * 5.1 + 1.3) > 0.55 ? 0.25 : 0.85 + 0.15 * Math.sin(c * 31);
  }
}

/** Every light dot on board in one draw call, plus one for the halos. */
export function Lights({ specs, night }: { specs: LightSpec[]; night: boolean }) {
  const dots = useRef<THREE.InstancedMesh>(null);
  const halos = useMemo(() => specs.filter((s) => s.halo), [specs]);
  const haloGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(halos.flatMap((s) => s.p)), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(halos.length * 3), 3));
    return g;
  }, [halos]);
  const haloMat = useMemo(
    () =>
      new THREE.PointsMaterial({
        size: 26,
        sizeAttenuation: false,
        map: glowTexture(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const base = useMemo(() => specs.map((s) => new THREE.Color(s.color)), [specs]);
  const haloBase = useMemo(() => halos.map((s) => new THREE.Color(s.color)), [halos]);

  useEffect(() => {
    const m = dots.current;
    if (!m) return;
    const o = new THREE.Object3D();
    specs.forEach((s, i) => {
      o.position.set(s.p[0], s.p[1], s.p[2]);
      o.scale.setScalar(s.size ?? 0.035);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, base[i]);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [specs, base]);

  useEffect(
    () => () => {
      haloGeo.dispose();
      haloMat.dispose();
    },
    [haloGeo, haloMat],
  );

  useFrame(({ clock }) => {
    const m = dots.current;
    const t = clock.elapsedTime;
    const boost = night ? 1.2 : 1;
    if (m?.instanceColor) {
      const arr = m.instanceColor.array as Float32Array;
      for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        const k = level(s.mode ?? "steady", t, s.rate ?? 1, s.phase ?? 0) * boost;
        arr[i * 3] = base[i].r * k;
        arr[i * 3 + 1] = base[i].g * k;
        arr[i * 3 + 2] = base[i].b * k;
      }
      m.instanceColor.needsUpdate = true;
    }
    const hc = haloGeo.attributes.color as THREE.BufferAttribute;
    const harr = hc.array as Float32Array;
    for (let i = 0; i < halos.length; i++) {
      const s = halos[i];
      const k = level(s.mode ?? "steady", t, s.rate ?? 1, s.phase ?? 0) * (night ? 0.9 : 0.6);
      harr[i * 3] = haloBase[i].r * k;
      harr[i * 3 + 1] = haloBase[i].g * k;
      harr[i * 3 + 2] = haloBase[i].b * k;
    }
    hc.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={dots} args={[DOT, undefined, specs.length]} frustumCulled={false}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {halos.length > 0 && <points geometry={haloGeo} material={haloMat} frustumCulled={false} />}
    </group>
  );
}

/* ---------- Painted names (floor labels, door signs), all from one atlas ---------- */

export type LabelQuad = {
  row: number;
  w: number;
  h: number;
  pos: [number, number, number];
  rot?: [number, number, number];
  /** Part of the row to show, for short words (0..1 across). */
  u?: [number, number];
};

export function labelGeometry(quads: LabelQuad[], rows: number): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const parts = quads.map((l) => {
    const g = new THREE.PlaneGeometry(l.w, l.h);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const [u0, u1] = l.u ?? [0, 1];
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), 1 - (l.row + 1) / rows + uv.getY(i) / rows);
    }
    const r = l.rot ?? [0, 0, 0];
    m.compose(new THREE.Vector3(...l.pos), q.setFromEuler(e.set(r[0], r[1], r[2])), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    return g;
  });
  const out = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return out;
}

/* ---------- Small pieces several rooms share ---------- */

export function addPlant(b: Builder, x: number, z: number, scale = 1): void {
  b.at(x, 0, z, 0, () => {
    b.cyl("solid", 0.2, 0.15, 0.4, "#F6F3EC", [0, 0.2, 0]);
    b.cyl("detail", 0.17, 0.17, 0.02, "#6b4a33", [0, 0.39, 0]);
    const leaves: [number, number, number, number][] = [
      [0, 0.62, 0, 0.26],
      [0.13, 0.52, 0.08, 0.2],
      [-0.12, 0.55, -0.06, 0.2],
      [0.02, 0.85, -0.04, 0.17],
    ];
    leaves.forEach(([lx, ly, lz, r], i) => b.add("solid", LEAF, i % 2 ? "#3FA36B" : "#5BBF7E", [lx, ly, lz], [0, i, 0], [r, r, r]));
  }, scale);
}

const LEAF = new THREE.IcosahedronGeometry(1, 0);

export function addCrate(b: Builder, x: number, z: number, size = 0.5, y = 0, yaw = 0, color = "#D9A35B"): void {
  b.at(x, y, z, yaw, () => {
    b.rbox("solid", [size, size, size], 0.04, color, [0, size / 2, 0]);
    b.plane("detail", size * 0.7, size * 0.12, "#3A3F55", [0, size / 2, size / 2 + 0.004]);
    b.plane("detail", size * 0.7, size * 0.12, "#3A3F55", [0, size / 2, -size / 2 - 0.004], [0, Math.PI, 0]);
    b.box("detail", [size + 0.01, 0.04, size + 0.01], "#B7864A", [0, size * 0.82, 0]);
  });
}
