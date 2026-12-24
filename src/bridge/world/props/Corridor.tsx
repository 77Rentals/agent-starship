import { useCallback, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ROBOT_LOOP, ROOMS } from "../layout";
import { chevronTexture, seeded } from "../textures";
import { turnTo } from "../walk";
import { BATCH_MATERIALS, Builder, type LightSpec } from "./kit";
import { signAlong } from "../closeup";
import { CORRIDOR_HALF, SPINE_X0, SPINE_X1, WALL_H, WALL_T, besideSpine, corridorWalls, openings, roomWalls, type Opening, type Seg } from "./plan";
import { collectSpots, doorOpen, loopLength, nearAny, pointOnLoop, type Spot } from "./logic";

const FLOOR = "#D3D8E2";
const STRIP = "#9fe3ff";
const PANEL = "#2A3048";
const LEN = SPINE_X1 - SPINE_X0;
const MID = (SPINE_X0 + SPINE_X1) / 2;

const lighten = (hex: string, k: number) => `#${new THREE.Color(hex).lerp(new THREE.Color("#ffffff"), k).getHexString()}`;

/** A wall piece with its glowing top strip. */
export function addWall(b: Builder, seg: Seg, accent: string): void {
  const dx = seg.b[0] - seg.a[0];
  const dz = seg.b[1] - seg.a[1];
  const len = Math.hypot(dx, dz) + WALL_T;
  const yaw = Math.atan2(dx, dz);
  b.at((seg.a[0] + seg.b[0]) / 2, 0, (seg.a[1] + seg.b[1]) / 2, yaw, () => {
    b.box("solid", [WALL_T, WALL_H, len], "#F6F3EC", [0, WALL_H / 2, 0]);
    b.box("glow", [WALL_T * 0.7, 0.03, len - 0.02], accent, [0, WALL_H + 0.015, 0]);
  });
}

const at = (o: Opening, along: number): [number, number] => (o.axis === "x" ? [along, o.centre[1]] : [o.centre[0], along]);

/** Corridor-facing wall stretches, for the little wall panels. */
function corridorFaces(): { x0: number; x1: number; side: number }[] {
  const segs = [...corridorWalls(), ...ROOMS.filter(besideSpine).flatMap(roomWalls)].filter(
    (s) => Math.abs(s.a[1] - s.b[1]) < 1e-6 && Math.abs(Math.abs(s.a[1]) - (CORRIDOR_HALF + WALL_T / 2)) < 0.05,
  );
  return segs.map((s) => ({ x0: Math.min(s.a[0], s.b[0]), x1: Math.max(s.a[0], s.b[0]), side: Math.sign(s.a[1]) }));
}

function panelSpots(): { x: number; side: number }[] {
  const out: { x: number; side: number }[] = [];
  const doors = openings();
  const signs = doors.map((o) => at(o, signAlong(o, doors))[0]);
  for (const f of corridorFaces()) {
    for (let x = f.x0 + 0.7; x < f.x1 - 0.5; x += 2.3) {
      const clear = doors.every((o, i) => {
        const sx = signs[i];
        return Math.abs(x - o.centre[0]) > o.half + 0.6 && (o.axis !== "x" || Math.abs(x - sx) > 0.9);
      });
      if (clear) out.push({ x, side: f.side });
    }
  }
  return out;
}

export function addCorridor(b: Builder): void {
  b.box("detail", [LEN, 0.1, CORRIDOR_HALF * 2 + 0.02], FLOOR, [MID, -0.05, 0]);
  // Glowing floor strips: a thin line along each edge and short dashes inside it.
  for (const s of [-1, 1]) {
    b.plane("lamp", LEN, 0.025, STRIP, [MID, 0.004, s * (CORRIDOR_HALF - 0.05)], [-Math.PI / 2, 0, 0]);
    for (let x = SPINE_X0 + 0.75; x < SPINE_X1; x += 1.5) {
      b.plane("lamp", 0.3, 0.06, "#ffffff", [x, 0.006, s * (CORRIDOR_HALF - 0.16)], [-Math.PI / 2, 0, 0]);
    }
  }
  corridorWalls().forEach((seg) => addWall(b, seg, STRIP));

  for (const o of openings()) {
    const accent = o.room.accent;
    const yaw = o.axis === "x" ? 0 : Math.PI / 2;
    // Door frame: two posts with lit caps.
    for (const s of [-1, 1]) {
      const [x, z] = at(o, (o.axis === "x" ? o.centre[0] : o.centre[1]) + s * (o.half + 0.07));
      b.at(x, 0, z, yaw, () => {
        b.box("solid", [0.12, WALL_H + 0.08, 0.22], lighten(accent, 0.55), [0, (WALL_H + 0.08) / 2, 0]);
        b.box("glow", [0.13, 0.03, 0.23], accent, [0, WALL_H + 0.095, 0]);
      });
    }
  }

  // Wall panels facing the corridor.
  for (const p of panelSpots()) {
    const z = p.side * (CORRIDOR_HALF - 0.012);
    const yaw = p.side > 0 ? Math.PI : 0;
    b.at(p.x, 0, z, yaw, () => {
      b.rbox("detail", [0.5, 0.28, 0.03], 0.02, PANEL, [0, 0.33, 0]);
      b.plane("glow", 0.2, 0.025, STRIP, [-0.1, 0.4, 0.017]);
      b.plane("glow", 0.12, 0.025, "#ffcf6e", [-0.14, 0.36, 0.017]);
    });
  }
}

export function corridorLights(): LightSpec[] {
  const rnd = seeded(5);
  const colors = ["#3bff7a", "#ffb020", "#6FE7FF", "#ff5a5a"];
  const out: LightSpec[] = [];
  for (const p of panelSpots()) {
    const z = p.side * (CORRIDOR_HALF - 0.035);
    for (let k = 0; k < 3; k++) {
      out.push({
        p: [p.x + 0.08 + k * 0.07, 0.28, z],
        color: colors[Math.floor(rnd() * colors.length)],
        size: 0.022,
        mode: rnd() < 0.7 ? "blink" : "pulse",
        rate: 0.3 + rnd() * 1.4,
        phase: rnd(),
      });
    }
  }
  return out;
}

/* ---------- Moving parts ---------- */

/**
 * How far each leaf of a door may slide (west or north leaf first): as far as the wall it
 * slides into reaches, up to almost its own width.
 */
function pockets(o: Opening): [number, number] {
  const k = o.axis === "x" ? 0 : 1;
  const line = o.axis === "x" ? o.centre[1] : o.centre[0];
  const runs = [...corridorWalls(), ...ROOMS.flatMap(roomWalls)]
    .filter((s) => Math.abs(s.a[1 - k] - line) < 0.02 && Math.abs(s.b[1 - k] - line) < 0.02)
    .map((s): [number, number] => [Math.min(s.a[k], s.b[k]), Math.max(s.a[k], s.b[k])]);
  const c = o.centre[k];
  const reach = (dir: number) => {
    let edge = c + dir * o.half;
    for (let moved = true; moved; ) {
      moved = false;
      for (const [lo, hi] of runs) {
        const start = dir > 0 ? lo : hi;
        const end = dir > 0 ? hi : lo;
        if (Math.abs(start - edge) < 0.3 && (end - edge) * dir > 0.01) {
          edge = end;
          moved = true;
        }
      }
    }
    return Math.max(0.15, Math.min(o.half * 0.92, Math.abs(edge - c) - o.half + 0.05));
  };
  return [reach(-1), reach(1)];
}

const leafGeo = (() => {
  const b = new Builder();
  b.rbox("detail", [1, 0.5, 0.05], 0.02, "#ffffff", [0, 0.27, 0]);
  b.box("detail", [0.9, 0.08, 0.055], "#7f93b0", [0, 0.4, 0]);
  b.box("detail", [0.04, 0.4, 0.056], "#c5cede", [0.46, 0.27, 0]);
  return b.build().detail as THREE.BufferGeometry;
})();

const robotGeo = (() => {
  const b = new Builder();
  b.cyl("detail", 0.2, 0.21, 0.09, "#F4F6FA", [0, 0.07, 0], undefined, 24);
  b.cyl("detail", 0.215, 0.215, 0.035, "#3A3F55", [0, 0.04, 0], undefined, 24);
  b.add("detail", new THREE.SphereGeometry(0.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#DDE3EE", [0, 0.11, -0.02]);
  b.cyl("detail", 0.05, 0.05, 0.02, "#8C94A8", [0.13, 0.015, 0.14], undefined, 10);
  b.cyl("detail", 0.05, 0.05, 0.02, "#8C94A8", [-0.13, 0.015, 0.14], undefined, 10);
  return b.build().detail as THREE.BufferGeometry;
})();
const eyeGeo = new THREE.SphereGeometry(0.035, 10, 8);
const EYE_GO = new THREE.Color("#6FE7FF");
const EYE_WAIT = new THREE.Color("#FFB020");
const WHITE = new THREE.Color("#ffffff");

const ROBOT_SPEED = 0.5;
const ROBOT_SHY = 1;

/** One door leaf: where it rests closed and which way (and how far) it slides open. */
type Leaf = { door: number; x: number; z: number; dx: number; dz: number; yaw: number; width: number };

function leavesOf(doors: Opening[]): Leaf[] {
  const out: Leaf[] = [];
  doors.forEach((d, i) => {
    const room = pockets(d);
    [-1, 1].forEach((s, k) => {
      const along = s * (d.half / 2);
      const slide = s * room[k];
      out.push({
        door: i,
        x: d.axis === "x" ? d.centre[0] + along : d.centre[0],
        z: d.axis === "x" ? d.centre[1] : d.centre[1] + along,
        dx: d.axis === "x" ? slide : 0,
        dz: d.axis === "x" ? 0 : slide,
        yaw: d.axis === "x" ? 0 : Math.PI / 2,
        width: d.half + 0.03,
      });
    });
  });
  return out;
}

/** The corridor's moving parts: sliding doors, a chevron strip, the cleaning robot. */
/**
 * Door leaves slide on the idle frame timer: they cast no shadow and only move when someone is
 * near, and a figure walking to or from work already holds the full frame rate.
 */
export function CorridorLive({ positions, night }: { positions: Map<string, THREE.Vector3>; night: boolean }) {
  const doors = useMemo(() => openings(), []);
  const parts = useMemo(() => leavesOf(doors), [doors]);
  const leaves = useRef<THREE.InstancedMesh>(null);
  const open = useRef(doors.map(() => 0));
  const leafMat = useMemo(() => (BATCH_MATERIALS.detail as THREE.MeshStandardMaterial).clone(), []);
  const strip = useMemo(() => {
    const t = chevronTexture().clone();
    t.needsUpdate = true;
    t.repeat.x = LEN / 0.6;
    return new THREE.MeshBasicMaterial({ map: t, color: STRIP, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  }, []);
  const robot = useRef<THREE.Group>(null);
  const eyeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: EYE_GO, toneMapped: false }), []);
  const bot = useRef({ dist: ((Date.now() / 1000) * ROBOT_SPEED) % loopLength(ROBOT_LOOP), yaw: 0, at: { x: 0, z: 0, heading: 0 }, wait: 0 });
  const o = useMemo(() => new THREE.Object3D(), []);
  const spots = useMemo<Spot[]>(() => [], []);

  /** Writes one leaf's matrix for its door's current opening. */
  const place = useCallback(
    (m: THREE.InstancedMesh, k: number) => {
      const leaf = parts[k];
      const f = open.current[leaf.door];
      o.position.set(leaf.x + leaf.dx * f, 0, leaf.z + leaf.dz * f);
      o.rotation.set(0, leaf.yaw, 0);
      o.scale.set(leaf.width, 1, 1);
      o.updateMatrix();
      m.setMatrixAt(k, o.matrix);
    },
    [parts, o],
  );

  useEffect(() => {
    const m = leaves.current;
    if (!m) return;
    const c = new THREE.Color();
    for (let k = 0; k < parts.length; k++) {
      m.setColorAt(k, c.set(doors[parts[k].door].room.accent).lerp(WHITE, 0.6));
      place(m, k);
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [doors, parts, place]);

  useEffect(
    () => () => {
      leafMat.dispose();
      strip.map?.dispose();
      strip.dispose();
      eyeMat.dispose();
    },
    [leafMat, strip, eyeMat],
  );

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const m = leaves.current;
    collectSpots(positions, spots);
    let moving = false;
    if (m) {
      for (let i = 0; i < doors.length; i++) {
        const d = doors[i];
        const goal = doorOpen(d.centre, spots, d.axis, d.half) ? 1 : 0;
        const was = open.current[i];
        if (was === goal) continue;
        const now = was + (goal - was) * Math.min(1, dt * 7);
        open.current[i] = Math.abs(goal - now) < 0.002 ? goal : now;
        place(m, i * 2);
        place(m, i * 2 + 1);
        moving = true;
      }
      if (moving) m.instanceMatrix.needsUpdate = true;
    }

    if (strip.map) strip.map.offset.x = (strip.map.offset.x - dt * 0.35) % 1;
    strip.opacity = night ? 0.95 : 0.6;

    const g = robot.current;
    if (g) {
      const s = bot.current;
      pointOnLoop(ROBOT_LOOP, s.dist, s.at);
      const shy = nearAny(s.at.x, s.at.z, spots, ROBOT_SHY);
      if (shy) s.wait = 0.6;
      else if (s.wait > 0) s.wait -= dt;
      else s.dist += ROBOT_SPEED * dt;
      s.yaw += turnTo(s.yaw, s.at.heading) * Math.min(1, dt * 4);
      g.position.set(s.at.x, 0, s.at.z);
      g.rotation.y = s.yaw;
      eyeMat.color.copy(s.wait > 0 ? EYE_WAIT : EYE_GO);
    }
  });

  return (
    <group>
      <instancedMesh ref={leaves} args={[leafGeo, leafMat, doors.length * 2]} frustumCulled={false} receiveShadow />
      <mesh material={strip} position={[MID, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[LEN, 0.12]} />
      </mesh>
      <group ref={robot}>
        <mesh geometry={robotGeo} material={BATCH_MATERIALS.detail} />
        <mesh geometry={eyeGeo} material={eyeMat} position={[0, 0.14, 0.15]} />
      </group>
    </group>
  );
}
