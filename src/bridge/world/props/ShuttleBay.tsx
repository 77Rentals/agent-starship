import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SHUTTLE_SPOTS } from "../layout";
import { TOY_SCALE } from "../dimensions";
import { labelAtlas } from "../textures";
import { BATCH_MATERIALS, Builder, addCrate, type LightSpec } from "./kit";
import { piecesOf } from "./Lounge";
import { roomOf } from "./plan";
import { markCrew, type Pace } from "../pace";
import { shuttlePose, shuttleProgress, type ShuttlePose } from "./logic";

const BAY = "#8A7FD6";
const AMBER = "#FFB020";
const WHITE = "#F4F6FA";

export type ShuttleState = "parked" | "away";

function pad(b: Builder): void {
  const w = 2.0;
  const d = 3.1;
  for (const s of [-1, 1]) {
    b.plane("glow", w, 0.05, AMBER, [0, 0.006, s * d / 2], [-Math.PI / 2, 0, 0]);
    b.plane("glow", 0.05, d, AMBER, [s * w / 2, 0.006, 0], [-Math.PI / 2, 0, 0]);
  }
  b.cyl("detail", 0.75, 0.75, 0.006, "#C9CEDA", [0, 0.004, 0], undefined, 32);
  b.cyl("glow", 0.08, 0.08, 0.008, AMBER, [0, 0.006, 0], undefined, 12);
}

function liftRobotBody(b: Builder): void {
  b.rbox("solid", [0.48, 0.2, 0.56], 0.06, "#F2B33D", [0, 0.16, -0.05]);
  for (const x of [-0.25, 0.25]) for (const z of [-0.25, 0.15]) b.cyl("detail", 0.07, 0.07, 0.05, "#2A3048", [x, 0.07, z], [0, 0, Math.PI / 2], 14);
  for (const x of [-0.16, 0.16]) b.box("solid", [0.05, 0.95, 0.05], "#8C94A8", [x, 0.72, 0.2]);
  b.box("detail", [0.4, 0.05, 0.06], "#8C94A8", [0, 1.2, 0.2]);
  b.rbox("solid", [0.3, 0.22, 0.24], 0.06, "#F2B33D", [0, 0.38, -0.12]);
  b.rbox("detail", [0.22, 0.1, 0.02], 0.02, "#2A3048", [0, 0.4, 0.005]);
  b.plane("glow", 0.04, 0.04, "#6FE7FF", [-0.05, 0.405, 0.017]);
  b.plane("glow", 0.04, 0.04, "#6FE7FF", [0.05, 0.405, 0.017]);
}

export function addShuttleBay(b: Builder): void {
  const bay = roomOf("shuttle");
  piecesOf("shuttle", "shuttle").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => pad(b)));
  piecesOf("shuttle", "crate").forEach((p, i) => {
    addCrate(b, p.pos[0], p.pos[1], 0.5, 0, i * 0.3);
    if (i % 2 === 0) addCrate(b, p.pos[0], p.pos[1], 0.36, 0.5, -0.3 + i * 0.2, "#E6B872");
    else addCrate(b, p.pos[0] + 0.05, p.pos[1] - 0.55, 0.4, 0, 0.5, "#C98F4F");
  });
  piecesOf("shuttle", "lift-robot").forEach((p) => b.at(p.pos[0], 0, p.pos[1], p.facing, () => liftRobotBody(b)));
  // Briefing seats where the away team sits.
  for (const p of SHUTTLE_SPOTS) {
    b.at(p[0], 0, p[1], 0, () => {
      b.rbox("solid", [0.46, 0.3, 0.4], 0.06, "#5B6178", [0, 0.15, 0.04]);
      b.rbox("solid", [0.46, 0.5, 0.1], 0.04, BAY, [0, 0.45, 0.24]);
    }, TOY_SCALE);
  }
  // Hazard stripes along the outer wall, where the bay doors would open.
  const z = bay.z + bay.d - 0.16;
  for (let x = bay.x + 0.5; x < bay.x + bay.w - 0.4; x += 0.36) {
    b.plane("detail", 0.16, 0.12, AMBER, [x, 0.3, z], [0, Math.PI, 0.6]);
  }
}

export function shuttleBayLights(): LightSpec[] {
  const out: LightSpec[] = [];
  for (const p of piecesOf("shuttle", "shuttle")) {
    const s = Math.sin(p.facing);
    const c = Math.cos(p.facing);
    for (const [x, z] of [
      [-1, -1.55],
      [1, -1.55],
      [-1, 1.55],
      [1, 1.55],
    ]) {
      out.push({ p: [p.pos[0] + x * c + z * s, 0.03, p.pos[1] - x * s + z * c], color: AMBER, size: 0.04, mode: "blink", rate: 0.5, phase: (x + 1) * 0.25 + (z > 0 ? 0.5 : 0) });
    }
  }
  for (const p of piecesOf("shuttle", "lift-robot")) {
    const s = Math.sin(p.facing);
    const c = Math.cos(p.facing);
    out.push({ p: [p.pos[0] + 0.2 * s, 1.27, p.pos[1] + 0.2 * c], color: AMBER, size: 0.035, mode: "strobe", rate: 0.8, halo: true });
  }
  return out;
}

/* ---------- The shuttle and the lift robot's fork ---------- */

const shuttleParts = (() => {
  const b = new Builder();
  b.rbox("solid", [1.0, 0.6, 2.3], 0.26, WHITE, [0, 0.6, 0]);
  b.sphere("solid", [0.5, 0.3, 0.55], WHITE, [0, 0.6, 1.1]);
  b.box("glow", [1.02, 0.07, 1.9], BAY, [0, 0.42, -0.05]);
  b.sphere("glass", [0.36, 0.2, 0.5], "#7fb8ff", [0, 0.86, 0.72]);
  b.add("solid", new THREE.BoxGeometry(1, 1, 1), WHITE, [0, 0.5, -0.45], [0, 0, 0], [2.3, 0.06, 0.7]);
  for (const s of [-1, 1]) {
    b.box("solid", [0.05, 0.36, 0.42], BAY, [s * 1.13, 0.66, -0.6], [0, 0, s * 0.15]);
    b.cyl("solid", 0.17, 0.17, 0.7, "#DDE3EE", [s * 0.62, 0.55, -1.15], [Math.PI / 2, 0, 0], 18);
    b.cyl("detail", 0.14, 0.16, 0.06, "#3A3F55", [s * 0.62, 0.55, -1.52], [Math.PI / 2, 0, 0], 18);
    b.cyl("glow", 0.12, 0.12, 0.02, "#6FE7FF", [s * 0.62, 0.55, -1.555], [Math.PI / 2, 0, 0], 18);
    b.cyl("detail", 0.03, 0.03, 0.3, "#8C94A8", [s * 0.35, 0.16, 0.6]);
    b.cyl("detail", 0.03, 0.03, 0.3, "#8C94A8", [s * 0.35, 0.16, -0.7]);
    b.cyl("detail", 0.09, 0.09, 0.03, "#3A3F55", [s * 0.35, 0.015, 0.6]);
    b.cyl("detail", 0.09, 0.09, 0.03, "#3A3F55", [s * 0.35, 0.015, -0.7]);
  }
  b.box("detail", [0.5, 0.02, 0.3], "#3A3F55", [0, 0.905, -0.3]);
  return b.build();
})();

const fork = (() => {
  const b = new Builder();
  b.box("solid", [0.42, 0.04, 0.12], "#8C94A8", [0, 0, 0.26]);
  for (const x of [-0.12, 0.12]) b.box("solid", [0.06, 0.03, 0.42], "#8C94A8", [x, -0.005, 0.45]);
  addCrate(b, 0, 0.45, 0.34, 0.02, 0.2, "#D9A35B");
  return b.build();
})();

const decalGeo = new THREE.PlaneGeometry(0.42, 0.42 * 0.75);

/** How far the shuttle sits from its parking spot; tilt lifts the nose (radians), scale shrinks it away. */
export type ShuttleOffset = { y: number; forward: number; tilt?: number; scale?: number };

export function ShuttleBayLive({ shuttle, offset, pace }: { shuttle: ShuttleState; offset?: ShuttleOffset; pace: Pace }) {
  const ship = piecesOf("shuttle", "shuttle")[0];
  const robot = piecesOf("shuttle", "lift-robot")[0];
  const group = useRef<THREE.Group>(null);
  const forkRef = useRef<THREE.Group>(null);
  /** Where the shuttle was last drawn, so a move (or hiding it) can refresh its shadow. */
  const last = useRef({ y: NaN, f: NaN, tilt: NaN, scale: NaN, visible: true });
  // Flight progress, 0 parked to 1 away. It starts where the state is, so opening the page
  // during a mission shows the bay empty rather than a take-off.
  const flight = useRef<{ p: number; pose: ShuttlePose }>({
    p: shuttle === "away" ? 1 : 0,
    pose: { y: 0, forward: 0, tilt: 0, scale: 1 },
  });
  const decal = useMemo(() => {
    const { texture } = labelAtlas(["01"]);
    const t = texture.clone();
    t.needsUpdate = true;
    t.repeat.set(0.24, 1);
    t.offset.set(0.38, 0);
    return new THREE.MeshBasicMaterial({ map: t, color: BAY, transparent: true, depthWrite: false, toneMapped: false });
  }, []);
  useEffect(
    () => () => {
      decal.map?.dispose();
      decal.dispose();
    },
    [decal],
  );

  useFrame(({ clock }, rawDt) => {
    const g = group.current;
    if (g && ship) {
      // A given offset wins (posing it by hand); otherwise the shuttle flies itself.
      const fl = flight.current;
      // Real time, not clamped like walking: a slow or throttled frame rate must not stretch the flight.
      fl.p = shuttleProgress(fl.p, shuttle === "away", Math.min(rawDt, 1));
      const pose = offset ? null : shuttlePose(fl.p, fl.pose);
      const y = offset?.y ?? pose?.y ?? 0;
      const f = offset?.forward ?? pose?.forward ?? 0;
      const tilt = offset?.tilt ?? pose?.tilt ?? 0;
      const scale = offset?.scale ?? pose?.scale ?? 1;
      g.position.set(ship.pos[0] + Math.sin(ship.facing) * f, y, ship.pos[1] + Math.cos(ship.facing) * f);
      g.rotation.set(-tilt, ship.facing, 0, "YXZ");
      g.scale.setScalar(Math.max(0.001, scale));
      g.visible = offset ? shuttle === "parked" || y > 0 || f !== 0 : scale > 0.001;
      // The shadow map only redraws on crew motion: a shuttle that moved or vanished counts.
      const l = last.current;
      if (l.y !== y || l.f !== f || l.tilt !== tilt || l.scale !== scale || l.visible !== g.visible) {
        l.y = y;
        l.f = f;
        l.tilt = tilt;
        l.scale = scale;
        l.visible = g.visible;
        markCrew(pace, performance.now());
      }
    }
    const k = forkRef.current;
    if (k) {
      // Up, wait, down, wait: a slow twelve second shift.
      const c = (clock.elapsedTime % 12) / 12;
      const lift = c < 0.3 ? c / 0.3 : c < 0.5 ? 1 : c < 0.8 ? 1 - (c - 0.5) / 0.3 : 0;
      k.position.y = 0.14 + (lift * lift * (3 - 2 * lift)) * 0.62;
    }
  });

  return (
    <group>
      {ship && (
        <group ref={group} position={[ship.pos[0], 0, ship.pos[1]]} rotation={[0, ship.facing, 0]}>
          {shuttleParts.solid && <mesh geometry={shuttleParts.solid} material={BATCH_MATERIALS.solid} castShadow receiveShadow />}
          {shuttleParts.detail && <mesh geometry={shuttleParts.detail} material={BATCH_MATERIALS.detail} />}
          {shuttleParts.glow && <mesh geometry={shuttleParts.glow} material={BATCH_MATERIALS.glow} />}
          {shuttleParts.glass && <mesh geometry={shuttleParts.glass} material={BATCH_MATERIALS.glass} />}
          <mesh geometry={decalGeo} material={decal} position={[0.505, 0.62, 0.15]} rotation={[0, Math.PI / 2, 0]} />
          <mesh geometry={decalGeo} material={decal} position={[-0.505, 0.62, 0.15]} rotation={[0, -Math.PI / 2, 0]} />
        </group>
      )}
      {robot && (
        <group position={[robot.pos[0], 0, robot.pos[1]]} rotation={[0, robot.facing, 0]}>
          <group ref={forkRef}>
            {fork.solid && <mesh geometry={fork.solid} material={BATCH_MATERIALS.solid} />}
            {fork.detail && <mesh geometry={fork.detail} material={BATCH_MATERIALS.detail} />}
          </group>
        </group>
      )}
    </group>
  );
}
