import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { TOY_SCALE } from "./dimensions";
import { markProps, type Pace } from "./pace";
import { MAX_BURSTS, type SparkBursts } from "./bursts";

/** How long a burst lasts, in seconds. */
export const BURST_S = 1.5;
const PER_BURST = 18;
const GRAVITY = -3.2;
/** Bursts start around the figure's head. */
const START_Y = 0.95 * TOY_SCALE;

// Every burst throws the same fan of sparks: up and out, spread round by the golden angle.
const VELOCITY = (() => {
  const out = new Float32Array(PER_BURST * 3);
  for (let i = 0; i < PER_BURST; i++) {
    const a = i * 2.39996;
    const reach = 0.7 + ((i * 7) % 5) * 0.12;
    out[i * 3] = Math.cos(a) * reach;
    out[i * 3 + 1] = 1.5 + ((i * 5) % 7) * 0.13;
    out[i * 3 + 2] = Math.sin(a) * reach;
  }
  return out;
})();

const GEOMETRY = new THREE.OctahedronGeometry(0.06, 0);
const MATERIAL = new THREE.MeshBasicMaterial({ toneMapped: false });
const COLORS = ["#FFE27A", "#FFFFFF", "#7FE9FF"].map((c) => new THREE.Color(c));
const dummy = new THREE.Object3D();

/** Sparkle bursts for finished work: one instanced mesh, drawn only while a burst plays. */
export default function Sparkles({ bursts, pace }: { bursts: SparkBursts; pace: Pace }) {
  const mesh = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    for (let i = 0; i < MAX_BURSTS * PER_BURST; i++) m.setColorAt(i, COLORS[i % COLORS.length]);
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, []);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const now = performance.now();
    let n = 0;
    for (let b = 0; b < MAX_BURSTS; b++) {
      const age = (now - bursts.start[b]) / 1000;
      if (!(age >= 0 && age < BURST_S)) continue;
      const fade = 1 - age / BURST_S;
      for (let i = 0; i < PER_BURST; i++) {
        const k = i * 3;
        dummy.position.set(
          bursts.x[b] + VELOCITY[k] * age,
          START_Y + VELOCITY[k + 1] * age + 0.5 * GRAVITY * age * age,
          bursts.z[b] + VELOCITY[k + 2] * age,
        );
        const twinkle = 0.65 + 0.35 * Math.sin(age * 22 + i * 1.7);
        dummy.scale.setScalar(Math.max(0.001, fade * twinkle));
        dummy.rotation.set(age * 4 + i, age * 6, 0);
        dummy.updateMatrix();
        m.setMatrixAt(n++, dummy.matrix);
      }
    }
    m.count = n;
    m.visible = n > 0;
    if (n > 0) {
      m.instanceMatrix.needsUpdate = true;
      markProps(pace, now);
    }
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[GEOMETRY, MATERIAL, MAX_BURSTS * PER_BURST]}
      frustumCulled={false}
      visible={false}
    />
  );
}
