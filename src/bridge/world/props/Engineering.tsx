import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ACTIVITY_SPOTS, type Furniture } from "../layout";
import { Builder, type LightSpec } from "./kit";
import { piecesOf } from "./Lounge";

const TEAL = "#3FC1C9";
const PIPE = "#8C94A8";
const CORE_H = 1.9;
const CORE_R = 0.4;

const core = () => piecesOf("engineering", "core")[0] as Furniture | undefined;

/** Floor pipes from each wall conduit to the core's plinth: [x0, z0, x1, z1]. */
function floorRuns(): [number, number, number, number][] {
  const c = core();
  if (!c) return [];
  return piecesOf("engineering", "conduit").map((p) => {
    const dx = c.pos[0] - p.pos[0];
    const dz = c.pos[1] - p.pos[1];
    const len = Math.hypot(dx, dz);
    const stop = (len - 0.8) / len;
    const start = 0.25 / len;
    return [p.pos[0] + dx * start, p.pos[1] + dz * start, p.pos[0] + dx * stop, p.pos[1] + dz * stop];
  });
}

function conduit(b: Builder): void {
  b.rbox("solid", [0.9, 1.3, 0.16], 0.04, "#3A4160", [0, 0.65, -0.05]);
  for (const x of [-0.27, 0, 0.27]) {
    b.cyl("solid", 0.06, 0.06, 1.24, PIPE, [x, 0.66, 0.06], undefined, 12);
    b.cyl("glow", 0.065, 0.065, 0.05, TEAL, [x, 0.95, 0.06], undefined, 12);
    b.cyl("glow", 0.065, 0.065, 0.05, TEAL, [x, 0.45, 0.06], undefined, 12);
  }
  b.box("detail", [0.82, 0.08, 0.1], "#2A3048", [0, 1.22, 0.05]);
}

function bench(b: Builder): void {
  b.rbox("solid", [0.56, 0.24, 1.28], 0.06, "#5B6178", [0, 0.14, 0]);
  b.rbox("solid", [0.5, 0.1, 1.2], 0.05, "#9FD8DC", [0, 0.31, 0]);
  b.rbox("detail", [0.42, 0.1, 0.24], 0.05, "#F6F3EC", [0, 0.39, 0.46], [0.15, 0, 0]);
  b.box("glow", [0.02, 0.02, 1.1], TEAL, [0.285, 0.12, 0]);
}

export function addEngineering(b: Builder): void {
  const c = core();
  if (c) {
    b.at(c.pos[0], 0, c.pos[1], 0, () => {
      b.cyl("solid", 0.8, 0.9, 0.22, "#3A4160", [0, 0.11, 0], undefined, 32);
      b.cyl("glow", 0.82, 0.82, 0.02, TEAL, [0, 0.2, 0], undefined, 32);
      b.cyl("solid", 0.55, 0.62, 0.12, "#8C94A8", [0, 0.28, 0], undefined, 28);
      b.cyl("glass", CORE_R, CORE_R, CORE_H, "#cfffff", [0, 0.34 + CORE_H / 2, 0], undefined, 28);
      b.cyl("solid", 0.55, 0.48, 0.14, "#8C94A8", [0, 0.34 + CORE_H + 0.07, 0], undefined, 28);
      b.cyl("solid", 0.3, 0.42, 0.12, "#3A4160", [0, 0.34 + CORE_H + 0.2, 0], undefined, 24);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        b.box("solid", [0.08, CORE_H, 0.08], "#5B6178", [Math.cos(a) * (CORE_R + 0.07), 0.34 + CORE_H / 2, Math.sin(a) * (CORE_R + 0.07)]);
      }
    });
  }
  piecesOf("engineering", "conduit").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => conduit(b)));
  for (const [x0, z0, x1, z1] of floorRuns()) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    b.at((x0 + x1) / 2, 0, (z0 + z1) / 2, yaw, () => {
      b.cyl("detail", 0.07, 0.07, len, PIPE, [0, 0.07, 0], [Math.PI / 2, 0, 0], 12);
      for (let z = -len / 2 + 0.3; z < len / 2; z += 0.6) b.cyl("detail", 0.085, 0.085, 0.05, "#5B6178", [0, 0.07, z], [Math.PI / 2, 0, 0], 12);
    });
  }
  piecesOf("engineering", "bench").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => bench(b)));
  // A mat under each stretching spot, reaching forward so the floor name stays readable.
  ACTIVITY_SPOTS.filter((s) => s.kind === "stretch").forEach((s, i) =>
    b.at(s.pos[0], 0, s.pos[1], s.facing, () => b.rbox("detail", [0.66, 0.02, 0.95], 0.01, i % 2 ? "#E68A5C" : "#8A7FD6", [0, 0.012, 0.22])),
  );
}

export function engineeringLights(): LightSpec[] {
  const out: LightSpec[] = [];
  piecesOf("engineering", "conduit").forEach((p, k) => {
    const s = Math.sin(p.facing);
    const c = Math.cos(p.facing);
    [-0.3, -0.1, 0.1, 0.3].forEach((x, i) =>
      out.push({ p: [p.pos[0] + x * c + 0.12 * s, 1.22, p.pos[1] - x * s + 0.12 * c], color: i % 2 ? "#3bff7a" : TEAL, size: 0.02, mode: "blink", rate: 0.5 + i * 0.2, phase: k * 0.3 }),
    );
  });
  const c = core();
  if (c) out.push({ p: [c.pos[0], 0.34 + CORE_H + 0.3, c.pos[1]], color: TEAL, size: 0.06, mode: "pulse", rate: 0.6, halo: true });
  return out;
}

/* ---------- The core's pulse and energy running down the pipes ---------- */

const columnGeo = new THREE.CylinderGeometry(CORE_R * 0.55, CORE_R * 0.55, CORE_H - 0.06, 20, 1, true);
const ringGeo = new THREE.TorusGeometry(CORE_R + 0.02, 0.025, 6, 28);
const sparkGeo = new THREE.SphereGeometry(0.05, 8, 6);
const RINGS = 3;
const SPARKS_PER_RUN = 2;
const CORE_DIM = new THREE.Color("#2aa9b8");
const CORE_BRIGHT = new THREE.Color("#c8ffff");

export function EngineeringLive({ night }: { night: boolean }) {
  const c = core();
  const runs = useMemo(floorRuns, []);
  const column = useMemo(
    () => new THREE.MeshBasicMaterial({ color: CORE_DIM, transparent: true, opacity: 0.85, toneMapped: false }),
    [],
  );
  const glowMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#8ff6ff", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    [],
  );
  const rings = useRef<THREE.InstancedMesh>(null);
  const sparks = useRef<THREE.InstancedMesh>(null);
  const o = useMemo(() => new THREE.Object3D(), []);
  useEffect(
    () => () => {
      column.dispose();
      glowMat.dispose();
    },
    [column, glowMat],
  );

  useFrame(({ clock }) => {
    if (!c) return;
    const t = clock.elapsedTime;
    const beat = Math.pow(0.5 + 0.5 * Math.sin(t * 2.4), 2);
    column.color.copy(CORE_DIM).lerp(CORE_BRIGHT, beat * (night ? 0.8 : 0.65));
    const r = rings.current;
    if (r) {
      for (let i = 0; i < RINGS; i++) {
        const k = (t * 0.35 + i / RINGS) % 1;
        o.position.set(c.pos[0], 0.4 + k * (CORE_H - 0.1), c.pos[1]);
        o.rotation.set(Math.PI / 2, 0, 0);
        o.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.12);
        o.updateMatrix();
        r.setMatrixAt(i, o.matrix);
      }
      r.instanceMatrix.needsUpdate = true;
    }
    const s = sparks.current;
    if (s) {
      let n = 0;
      for (let i = 0; i < runs.length; i++) {
        const run = runs[i];
        const x0 = run[0];
        const z0 = run[1];
        const x1 = run[2];
        const z1 = run[3];
        for (let j = 0; j < SPARKS_PER_RUN; j++) {
          const k = (t * 0.45 + j / SPARKS_PER_RUN + i * 0.21) % 1;
          o.position.set(x0 + (x1 - x0) * k, 0.07, z0 + (z1 - z0) * k);
          o.rotation.set(0, 0, 0);
          o.scale.setScalar(Math.sin(k * Math.PI));
          o.updateMatrix();
          s.setMatrixAt(n++, o.matrix);
        }
      }
      s.instanceMatrix.needsUpdate = true;
    }
  });

  if (!c) return null;
  return (
    <group>
      <mesh geometry={columnGeo} material={column} position={[c.pos[0], 0.34 + CORE_H / 2, c.pos[1]]} />
      <instancedMesh ref={rings} args={[ringGeo, glowMat, RINGS]} frustumCulled={false} />
      {runs.length > 0 && <instancedMesh ref={sparks} args={[sparkGeo, glowMat, runs.length * SPARKS_PER_RUN]} frustumCulled={false} />}
    </group>
  );
}
