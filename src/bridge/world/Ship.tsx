import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { CONSOLES, ROOMS, type Room, type RoomKey, type Vec } from "./layout";
import { TOY_SCALE } from "./dimensions";
import { glowTexture, labelAtlas, screenTexture, spaceTexture, viewscreenTextTexture } from "./textures";
import { markIdle, type Pace } from "./pace";
import { signOpacity, zoomRatio, type ZoomView } from "./closeup";
import { BATCH_MATERIALS, Batches, Builder, Lights, labelGeometry, setNight, type LabelQuad } from "./props/kit";
import { FLAT, WALL_H, WALL_T, besideSpine, isBow, roomOf, roomShape, roomWalls } from "./props/plan";
import { chairYaw, collectSpots, type Spot } from "./props/logic";
import { EngineGlow, addHull, hullLights } from "./props/Hull";
import { CorridorLive, addCorridor, addWall, corridorLights } from "./props/Corridor";
import { LoungeLive, addLounge, loungeLights } from "./props/Lounge";
import { LabsLive, addLabs, labsLights } from "./props/Labs";
import { ShuttleBayLive, addShuttleBay, shuttleBayLights, type ShuttleOffset, type ShuttleState } from "./props/ShuttleBay";
import { EngineeringLive, addEngineering, engineeringLights } from "./props/Engineering";
import { DecksLive, addDecks, decksLights } from "./props/Decks";

export type ConsoleState = "off" | "on" | "alert" | "soon";

const FLOOR = "#EFEBE3";
const AMBER = "#FFB020";

function carpetColor(accent: string): string {
  return `#${new THREE.Color(accent).lerp(new THREE.Color("#5d6378"), 0.5).getHexString()}`;
}

/* ---------- Consoles ---------- */

type Desk = { station?: string; pos: Vec; facing: number; accent: string; captain: boolean };

/** Every console on board: the stations' own, then two unmanned ones at the bow. */
const DESKS: Desk[] = (() => {
  const out: Desk[] = Object.entries(CONSOLES).map(([station, c]) => ({
    station,
    pos: c.pos,
    facing: c.facing,
    accent: roomOf(c.room).accent,
    captain: station === "captain",
  }));
  const r = roomOf("bridge");
  const radius = r.d / 2;
  const cx = r.x + r.w - radius;
  const cz = r.z + radius;
  for (const s of [-1, 1]) {
    const a = s * 0.85;
    out.push({
      pos: [cx + Math.cos(a) * (radius - 1.5), cz + Math.sin(a) * (radius - 1.5)],
      facing: Math.atan2(Math.cos(a), Math.sin(a)),
      accent: r.accent,
      captain: false,
    });
  }
  return out;
})();

/** Instance slot of each desk's swivel chair (the captain's chair is its own mesh). */
const CHAIR_SLOT = (() => {
  let k = 0;
  return DESKS.map((d) => (d.captain ? -1 : k++));
})();

/** Each empty chair rests at its own small angle off the desk. */
const REST = DESKS.map((d, i) => d.facing + (i % 2 ? 0.55 : -0.5) * (0.7 + ((i * 37) % 10) / 20));

function addConsole(b: Builder, d: Desk): void {
  b.at(d.pos[0], 0, d.pos[1], d.facing, () => {
    if (d.captain) b.cyl("solid", 0.12, 0.2, 0.24, "#5B6178", [0, 0.12, 0]);
    else {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.box("detail", [0.04, 0.03, 0.2], "#8C94A8", [Math.sin(a) * 0.1, 0.02, Math.cos(a) * 0.1], [0, a, 0]);
      }
      b.cyl("detail", 0.035, 0.035, 0.24, "#8C94A8", [0, 0.15, 0], undefined, 8);
    }
    b.at(0, 0, 0.58, 0, () => {
      b.rbox("solid", [0.9, 0.56, 0.42], 0.07, "#EEF0F4", [0, 0.28, 0]);
      b.box("detail", [0.8, 0.025, 0.32], "#2A3048", [0, 0.565, -0.02], [-0.22, 0, 0]);
      b.box("glow", [0.92, 0.05, 0.01], d.accent, [0, 0.3, 0.215]);
      b.frame([0, 0.98, 0.14], [0.12, 0, 0], () => {
        b.rbox("solid", [0.84, 0.48, 0.06], 0.03, "#2A3048", [0, 0, 0]);
        b.box("detail", [0.06, 0.2, 0.04], "#8C94A8", [0, -0.33, 0.02]);
      });
    });
  }, TOY_SCALE);
}

/** Screen and back-light placements, from the same nesting as addConsole. */
function screenMatrices(): { screens: THREE.Matrix4[]; backs: THREE.Matrix4[] } {
  const root = new THREE.Object3D();
  const body = new THREE.Object3D();
  const monitor = new THREE.Object3D();
  const screen = new THREE.Object3D();
  const back = new THREE.Object3D();
  root.add(body);
  body.add(monitor);
  monitor.add(screen, back);
  body.position.set(0, 0, 0.58);
  monitor.position.set(0, 0.98, 0.14);
  monitor.rotation.set(0.12, 0, 0);
  screen.position.set(0, 0, -0.032);
  screen.rotation.set(0, Math.PI, 0);
  back.position.set(0, 0.12, 0.032);
  const screens: THREE.Matrix4[] = [];
  const backs: THREE.Matrix4[] = [];
  for (const d of DESKS) {
    root.position.set(d.pos[0], 0, d.pos[1]);
    root.rotation.set(0, d.facing, 0);
    root.scale.setScalar(TOY_SCALE);
    root.updateMatrixWorld(true);
    screens.push(screen.matrixWorld.clone());
    backs.push(back.matrixWorld.clone());
  }
  return { screens, backs };
}

const SCREEN_TINT: Record<ConsoleState, THREE.Color> = {
  off: new THREE.Color("#4a5878"),
  on: new THREE.Color("#ffffff"),
  alert: new THREE.Color(AMBER),
  soon: new THREE.Color("#5fb8c8"),
};
const WHITE = new THREE.Color("#ffffff");

const screenGeo = new THREE.PlaneGeometry(0.76, 0.4);
const backGeo = new THREE.PlaneGeometry(0.5, 0.05);
/** Click target over a console's desk and monitor (the console is drawn at TOY_SCALE). */
const hitGeo = new THREE.BoxGeometry(1.08, 1.5, 0.7);

const swivelSeat = (() => {
  const b = new Builder();
  b.rbox("solid", [0.44, 0.05, 0.42], 0.02, "#9aa1b4", [0, 0.255, 0]);
  b.rbox("solid", [0.42, 0.08, 0.4], 0.035, "#ffffff", [0, 0.3, 0.01]);
  b.rbox("solid", [0.4, 0.3, 0.06], 0.03, "#ffffff", [0, 0.5, -0.23], [-0.08, 0, 0]);
  b.box("solid", [0.04, 0.2, 0.04], "#9aa1b4", [0, 0.33, -0.22]);
  return b.build().solid as THREE.BufferGeometry;
})();

const captainSeat = (() => {
  const b = new Builder();
  b.rbox("solid", [0.6, 0.1, 0.5], 0.04, "#3A3F55", [0, 0.28, 0]);
  b.rbox("solid", [0.6, 0.55, 0.1], 0.04, "#3A3F55", [0, 0.55, -0.26]);
  for (const s of [-1, 1]) b.rbox("solid", [0.08, 0.08, 0.42], 0.03, roomOf("bridge").accent, [s * 0.32, 0.43, -0.02]);
  return b.build().solid as THREE.BufferGeometry;
})();

/**
 * Every console's screen, back light and swivel chair, instanced, plus invisible hit boxes
 * for clicks. Chairs turn to meet whoever walks up and face the desk once someone sits.
 */
function Consoles({
  states,
  positions,
  pace,
  onSelect,
}: {
  states: Record<string, ConsoleState>;
  positions: Map<string, THREE.Vector3>;
  pace: Pace;
  onSelect: (station: string) => void;
}) {
  const placed = useMemo(screenMatrices, []);
  const screens = useRef<THREE.InstancedMesh>(null);
  const backs = useRef<THREE.InstancedMesh>(null);
  const chairs = useRef<THREE.InstancedMesh>(null);
  const captain = useRef<THREE.Group>(null);
  const [hover, setHover] = useState<number | null>(null);
  const hovered = useRef(false);
  /** Desk index of each instanced swivel chair. */
  const swivels = useMemo(() => DESKS.flatMap((d, i) => (d.captain ? [] : [i])), []);
  const captainIndex = DESKS.findIndex((d) => d.captain);
  const yaw = useRef(REST.slice());
  const o = useMemo(() => new THREE.Object3D(), []);
  const spots = useMemo<Spot[]>(() => [], []);
  /** Writes one swivel chair's matrix at its current yaw. */
  const placeChair = useCallback(
    (c: THREE.InstancedMesh, k: number) => {
      const i = swivels[k];
      o.position.set(DESKS[i].pos[0], 0, DESKS[i].pos[1]);
      o.rotation.set(0, yaw.current[i], 0);
      o.scale.setScalar(TOY_SCALE);
      o.updateMatrix();
      c.setMatrixAt(k, o.matrix);
    },
    [swivels, o],
  );
  const tint = useMemo(() => new THREE.Color(), []);
  const accents = useMemo(() => DESKS.map((d) => new THREE.Color(d.accent)), []);
  const scroll = useMemo(() => new THREE.InstancedBufferAttribute(new Float32Array(DESKS.map((d) => (d.pos[0] * 0.37 + d.pos[1] * 0.11) % 1)), 1), []);
  const screenGeometry = useMemo(() => {
    const g = screenGeo.clone();
    g.setAttribute("aScroll", scroll);
    return g;
  }, [scroll]);

  const mats = useMemo(() => {
    const screen = new THREE.MeshBasicMaterial({ map: screenTexture(), toneMapped: false });
    // Each screen scrolls its text on its own: an offset per instance, added in the shader.
    screen.onBeforeCompile = (shader) => {
      shader.vertexShader = `attribute float aScroll;\n${shader.vertexShader}`.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv.y += aScroll;\n#endif",
      );
    };
    screen.customProgramCacheKey = () => "console-screen";
    return {
      screen,
      back: new THREE.MeshBasicMaterial({ toneMapped: false }),
      chair: (BATCH_MATERIALS.solid as THREE.MeshStandardMaterial).clone(),
      hit: new THREE.MeshBasicMaterial(),
      highlight: new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }),
    };
  }, []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  useEffect(() => {
    const s = screens.current;
    const b = backs.current;
    if (!s || !b) return;
    placed.screens.forEach((m, i) => s.setMatrixAt(i, m));
    placed.backs.forEach((m, i) => b.setMatrixAt(i, m));
    s.instanceMatrix.needsUpdate = true;
    b.instanceMatrix.needsUpdate = true;
    const c = chairs.current;
    if (c) {
      for (let k = 0; k < swivels.length; k++) {
        c.setColorAt(k, accents[swivels[k]]);
        placeChair(c, k);
      }
      c.instanceMatrix.needsUpdate = true;
      if (c.instanceColor) c.instanceColor.needsUpdate = true;
    }
    if (captain.current && captainIndex >= 0) captain.current.rotation.y = yaw.current[captainIndex];
  }, [placed, swivels, accents, placeChair, captainIndex]);
  useEffect(() => () => screenGeometry.dispose(), [screenGeometry]);

  useEffect(
    () => () => {
      if (hovered.current) document.body.style.cursor = "";
    },
    [],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const s = screens.current;
    const b = backs.current;
    if (s && b) {
      for (let i = 0; i < DESKS.length; i++) {
        const d = DESKS[i];
        const state = (d.station && states[d.station]) || "off";
        if (state === "on") {
          scroll.array[i] = (scroll.array[i] + dt * 0.12) % 1;
          tint.copy(accents[i]).lerp(WHITE, 0.35).multiplyScalar(1.15 + Math.sin(t * 5 + d.pos[0]) * 0.1);
        } else if (state === "alert") {
          tint.copy(SCREEN_TINT.alert).multiplyScalar(0.85 + (Math.sin(t * 4) * 0.5 + 0.5) * 0.4);
        } else {
          tint.copy(SCREEN_TINT[state]);
        }
        s.setColorAt(i, tint);
        if (state === "off") tint.copy(accents[i]).multiplyScalar(0.45);
        b.setColorAt(i, tint);
      }
      scroll.needsUpdate = true;
      if (s.instanceColor) s.instanceColor.needsUpdate = true;
      if (b.instanceColor) b.instanceColor.needsUpdate = true;
    }

    collectSpots(positions, spots);
    let turning = false;
    const c = chairs.current;
    for (let i = 0; i < DESKS.length; i++) {
      const d = DESKS[i];
      let diff = chairYaw(d.pos, d.facing, REST[i], spots) - yaw.current[i];
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) <= 0.002) continue;
      yaw.current[i] += diff * Math.min(1, dt * 5);
      turning = true;
      if (i === captainIndex) {
        if (captain.current) captain.current.rotation.y = yaw.current[i];
      } else if (c) {
        placeChair(c, CHAIR_SLOT[i]);
        c.instanceMatrix.needsUpdate = true;
      }
    }
    // A turning chair moves its shadow. A worker sitting down already holds full rate.
    if (turning) markIdle(pace, performance.now());
  });

  const capDesk = DESKS[captainIndex];
  const hoverDesk = hover === null ? null : DESKS[hover];
  return (
    <group>
      <instancedMesh ref={screens} args={[screenGeometry, mats.screen, DESKS.length]} frustumCulled={false} />
      <instancedMesh ref={backs} args={[backGeo, mats.back, DESKS.length]} frustumCulled={false} />
      <instancedMesh ref={chairs} args={[swivelSeat, mats.chair, swivels.length]} frustumCulled={false} castShadow receiveShadow />
      {capDesk && (
        <group ref={captain} position={[capDesk.pos[0], 0, capDesk.pos[1]]} scale={TOY_SCALE}>
          <mesh geometry={captainSeat} material={BATCH_MATERIALS.solid} castShadow />
        </group>
      )}
      {DESKS.map((d, i) =>
        d.station ? (
          <mesh
            key={d.station}
            geometry={hitGeo}
            material={mats.hit}
            visible={false}
            position={[d.pos[0] + Math.sin(d.facing) * 0.72, 0.74, d.pos[1] + Math.cos(d.facing) * 0.72]}
            rotation={[0, d.facing, 0]}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              if (e.delta > 4) return;
              e.stopPropagation();
              onSelect(d.station as string);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              hovered.current = true;
              setHover(i);
              document.body.style.cursor = "pointer";
            }}
            onPointerOut={() => {
              hovered.current = false;
              setHover(null);
              document.body.style.cursor = "";
            }}
          />
        ) : null,
      )}
      {hoverDesk && (
        <mesh
          material={mats.highlight}
          position={[hoverDesk.pos[0] + Math.sin(hoverDesk.facing) * 0.45, 0.02, hoverDesk.pos[1] + Math.cos(hoverDesk.facing) * 0.45]}
          rotation={[-Math.PI / 2, 0, 0]}
          material-color={hoverDesk.accent}
        >
          <planeGeometry args={[2.2, 2.2]} />
        </mesh>
      )}
    </group>
  );
}

/* ---------- Static ship ---------- */

function addFloor(b: Builder, room: Room): void {
  const slab = new THREE.ExtrudeGeometry(roomShape(room), { depth: 0.1, bevelEnabled: false });
  b.add("detail", slab, [FLOOR, FLOOR], [0, 0, 0], FLAT);
  slab.dispose();
  const carpet = new THREE.ExtrudeGeometry(roomShape(room, 0.55), { depth: 0.004, bevelEnabled: false });
  const c = carpetColor(room.accent);
  b.add("detail", carpet, [c, c], [0, 0.004, 0], FLAT);
  carpet.dispose();
}

function floorLabel(room: Room, row: number): LabelQuad {
  const bow = isBow(room);
  const width = bow ? 2.2 : Math.min(3.4, room.w - 1.2);
  const nearSpine = besideSpine(room);
  const north = room.z + room.d <= 0;
  const z = nearSpine ? (north ? room.z + room.d - 0.95 : room.z + 0.95) : room.z + room.d - (bow ? 0.7 : 0.95);
  const x = bow ? room.x + width / 2 + 0.25 : room.x + room.w / 2;
  return { row, w: width, h: width * 0.1875, pos: [x, 0.008, z], rot: [-Math.PI / 2, 0, 0] };
}

function addBridge(b: Builder): void {
  const r = roomOf("bridge");
  const radius = r.d / 2;
  const cx = r.x + r.w - radius;
  const cz = r.z + radius;
  // The curved bow wall, solid so its inside face shows.
  const shell = new THREE.Shape();
  shell.absarc(cx, cz, radius, -Math.PI / 2, Math.PI / 2, false);
  shell.absarc(cx, cz, radius - WALL_T, Math.PI / 2, -Math.PI / 2, true);
  const wall = new THREE.ExtrudeGeometry(shell, { depth: WALL_H, bevelEnabled: false, curveSegments: 24 });
  b.add("solid", wall, "#F6F3EC", [0, WALL_H, 0], FLAT);
  wall.dispose();
  const strip = new THREE.TorusGeometry(radius - WALL_T / 2, 0.03, 6, 48, Math.PI);
  b.add("glow", strip, r.accent, [cx, WALL_H + 0.015, cz], [Math.PI / 2, 0, -Math.PI / 2]);
  strip.dispose();
  const arc = VIEW_ARC;
  const frame = new THREE.CylinderGeometry(radius - 0.12, radius - 0.12, 1.46, 48, 1, true, Math.PI / 2 - arc / 2 - 0.04, arc + 0.08);
  b.add("detail", frame, "#3A4160", [cx, WALL_H + 0.7, cz]);
  frame.dispose();
  for (const y of [WALL_H + 0.04, WALL_H + 1.36]) {
    const rim = new THREE.TorusGeometry(radius - 0.16, 0.035, 6, 40, arc);
    b.add("detail", rim, "#2A3048", [cx, y, cz], [Math.PI / 2, 0, -(Math.PI / 2 - arc / 2 - Math.PI / 2) - arc]);
    rim.dispose();
  }
  const ring = new THREE.RingGeometry(radius - 1.15, radius - 1.05, 48, 1, -Math.PI / 2, Math.PI);
  b.add("glow", ring, r.accent, [cx, 0.006, cz], [-Math.PI / 2, 0, 0]);
  ring.dispose();
}

const VIEW_ARC = 1.9;

type Built = { batches: ReturnType<Builder["build"]>; labels: THREE.BufferGeometry; atlas: THREE.Texture };

function buildShip(): Built {
  const b = new Builder();
  const names = ROOMS.map((r) => r.name);
  const atlas = labelAtlas(names);
  addHull(b);
  ROOMS.forEach((r) => addFloor(b, r));
  ROOMS.forEach((r) => roomWalls(r).forEach((seg) => addWall(b, seg, r.accent)));
  const quads = ROOMS.map((r) => floorLabel(r, atlas.row(r.name)));
  addCorridor(b);
  addBridge(b);
  DESKS.forEach((d) => addConsole(b, d));
  addLounge(b);
  addLabs(b);
  addShuttleBay(b);
  addEngineering(b);
  addDecks(b);
  return { batches: b.build(), labels: labelGeometry(quads, atlas.rows), atlas: atlas.texture };
}

/* ---------- The bridge viewscreen ---------- */

function Viewscreen({ text }: { text?: string }) {
  const r = roomOf("bridge");
  const radius = r.d / 2;
  const cx = r.x + r.w - radius;
  const cz = r.z + radius;
  const space = useMemo(() => {
    const t = spaceTexture().clone();
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = -1;
    return new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, toneMapped: false });
  }, []);
  const words = useMemo(() => {
    if (!text) return null;
    const t = viewscreenTextTexture(text);
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = -1;
    return new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false });
  }, [text]);
  useEffect(
    () => () => {
      space.map?.dispose();
      space.dispose();
    },
    [space],
  );
  useEffect(
    () => () => {
      words?.map?.dispose();
      words?.dispose();
    },
    [words],
  );
  useFrame((_, dt) => {
    if (space.map) space.map.offset.x = (space.map.offset.x - Math.min(dt, 0.1) * 0.01) % 1;
  });
  const textArc = 1.15;
  // The camera sees the right-hand end of the curve edge-on, so the words sit left of centre.
  const textTurn = 0.3;
  return (
    <group position={[cx, WALL_H + 0.7, cz]}>
      <mesh material={space}>
        <cylinderGeometry args={[radius - 0.2, radius - 0.2, 1.3, 48, 1, true, Math.PI / 2 - VIEW_ARC / 2, VIEW_ARC]} />
      </mesh>
      {words && (
        <mesh material={words} renderOrder={3}>
          <cylinderGeometry args={[radius - 0.22, radius - 0.22, 0.7, 32, 1, true, Math.PI / 2 - textArc / 2 + textTurn, textArc]} />
        </mesh>
      )}
    </group>
  );
}

/** The soft glow disc under a hologram, also used by the crew. */
export function GlowDisc({ color, size = 1, opacity = 0.6 }: { color: string; size?: number; opacity?: number }) {
  const tex = glowTexture();
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
      <planeGeometry args={[size, size]} />
      <meshBasicMaterial map={tex} color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/* ---------- Needs you: amber over a room's light strip ---------- */

const alertStrips = new Map<RoomKey, THREE.BufferGeometry | null>();

/** A slightly fatter copy of a room's light strip along the wall tops, built on first use. */
function alertStrip(key: RoomKey): THREE.BufferGeometry | null {
  if (!alertStrips.has(key)) {
    const r = roomOf(key);
    const b = new Builder();
    for (const seg of roomWalls(r)) {
      const dx = seg.b[0] - seg.a[0];
      const dz = seg.b[1] - seg.a[1];
      const len = Math.hypot(dx, dz) + WALL_T;
      b.at((seg.a[0] + seg.b[0]) / 2, 0, (seg.a[1] + seg.b[1]) / 2, Math.atan2(dx, dz), () => {
        b.box("glow", [WALL_T * 0.9, 0.05, len], AMBER, [0, WALL_H + 0.016, 0]);
      });
    }
    if (isBow(r)) {
      const radius = r.d / 2;
      const arc = new THREE.TorusGeometry(radius - WALL_T / 2, 0.045, 6, 48, Math.PI);
      b.add("glow", arc, AMBER, [r.x + r.w - radius, WALL_H + 0.016, r.z + radius], [Math.PI / 2, 0, -Math.PI / 2]);
      arc.dispose();
    }
    alertStrips.set(key, b.build().glow);
  }
  return alertStrips.get(key) ?? null;
}

const ALERT_MATERIAL = new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, depthWrite: false, toneMapped: false });

/** Pulses amber over the strips of rooms where someone waits for the captain. Nothing to draw otherwise. */
function AlertStrips({ rooms }: { rooms: RoomKey[] }) {
  useFrame(({ clock }) => {
    if (rooms.length) ALERT_MATERIAL.opacity = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 4));
  });
  return (
    <>
      {rooms.map((key) => {
        const geo = alertStrip(key);
        return geo && <mesh key={key} geometry={geo} material={ALERT_MATERIAL} renderOrder={2} />;
      })}
    </>
  );
}

/* ---------- The ship ---------- */

export type ShipProps = {
  consoleStates: Record<string, ConsoleState>;
  onSelect: (station: string) => void;
  /** Where every crew figure stands now (World keeps it current). Doors, chairs and the robot read it. */
  positions: Map<string, THREE.Vector3>;
  pace: Pace;
  night: boolean;
  /** Lights the lounge replicator's alcove (a crew member is getting a drink). */
  replicatorActive: boolean;
  /** Set by a crew member fetching a drink: the replicator also glows until then. */
  replicator?: { until: number };
  shuttle: ShuttleState;
  /** Lift-off offset for the shuttle, animated by the caller. */
  shuttleOffset?: ShuttleOffset;
  /** Short text across the bridge viewscreen, or nothing. */
  viewscreenText?: string;
  /** Rooms where a crew member waits for the captain: their light strips pulse amber. */
  alertRooms?: RoomKey[];
  /** The fitted zoom: the floor names fade out as the room signs fade in. */
  view?: ZoomView;
};

const NO_ROOMS: RoomKey[] = [];
const LABEL_OPACITY = 0.92;

function Ship({
  consoleStates,
  onSelect,
  positions,
  pace,
  night,
  replicatorActive,
  replicator,
  shuttle,
  shuttleOffset,
  viewscreenText,
  alertRooms = NO_ROOMS,
  view,
}: ShipProps) {
  const built = useMemo(buildShip, []);
  const lights = useMemo(
    () => [...hullLights(), ...corridorLights(), ...loungeLights(), ...labsLights(), ...shuttleBayLights(), ...engineeringLights(), ...decksLights()],
    [],
  );
  const labelMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: built.atlas, transparent: true, opacity: LABEL_OPACITY, depthWrite: false, toneMapped: false }),
    [built],
  );
  useEffect(
    () => () => {
      built.labels.dispose();
      labelMat.dispose();
    },
    [built, labelMat],
  );
  useEffect(() => setNight(night), [night]);

  // Up close the room signs carry the names, so the floor names give way to them.
  const labels = useRef<THREE.Mesh>(null);
  const shown = useRef(1);
  useFrame(({ camera }) => {
    if (!view || !labels.current) return;
    const k = 1 - signOpacity(zoomRatio(camera.zoom, view));
    if (k === shown.current) return;
    shown.current = k;
    labelMat.opacity = LABEL_OPACITY * k;
    labels.current.visible = k > 0;
  });

  return (
    <group>
      <Batches batches={built.batches} />
      <mesh ref={labels} geometry={built.labels} material={labelMat} renderOrder={1} />
      <Lights specs={lights} night={night} />
      <EngineGlow night={night} />
      <Viewscreen text={viewscreenText} />
      <AlertStrips rooms={alertRooms} />
      <Consoles states={consoleStates} positions={positions} pace={pace} onSelect={onSelect} />
      <CorridorLive positions={positions} night={night} />
      <LoungeLive replicatorActive={replicatorActive} replicator={replicator} night={night} />
      <LabsLive />
      <ShuttleBayLive shuttle={shuttle} offset={shuttleOffset} pace={pace} />
      <EngineeringLive night={night} />
      <DecksLive />
    </group>
  );
}

export default memo(Ship);
