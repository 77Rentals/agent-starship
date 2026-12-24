import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CrewGoal } from "./crew";
import { sameCrewProps } from "./sameGoal";
import { ACTIVITY_SPOTS, FURNITURE, roomAt, route, type Vec } from "./layout";
import { departureDelay, stepAlong, turnTo, type Departures } from "./walk";
import { GlowDisc } from "./Ship";
import { TOY_SCALE } from "./dimensions";
import { bubbleForm, type BubbleForm, type BubbleRoom, type BubbleSlot } from "./closeup";
import { bubbleWord } from "../view";
import { markCrew, markFigure, markIdle, onDutyMove, type Pace } from "./pace";
import { fireBurst, type SparkBursts } from "./bursts";
import { looksFor, propFor } from "./looks";
import {
  FIGURE_HOVER,
  FIGURE_MATERIAL,
  HEAD_Y,
  HIP_Y,
  HIT,
  HIT_MATERIAL,
  HIT_NAP,
  LEG_X,
  LEG_Y,
  MUG,
  PAD,
  PAD_MATERIAL,
  READING_TABLET,
  RING,
  RING_FOCUS,
  RING_HOVER,
  SHOULDER_X,
  SHOULDER_Y,
  armGeometry,
  bodyGeometry,
  headGeometry,
  legGeometry,
  lidsGeometry,
  propGeometry,
} from "./figure";
import {
  CHEER_S,
  REPLICATOR_GLOW_S,
  chatSpeaking,
  chessReach,
  chessSide,
  fistPump,
  keepsCup,
  postureOf,
  propSide,
  replicatorStep,
  restYaw,
  sip,
  stretchPose,
  waveAt,
  type Pose,
} from "./poses";

/** Walking pace in metres per second. */
const WALK_SPEED = 1.6;
/** How far to the right of the spine a walker keeps, so people going opposite ways pass. */
const KEEP_RIGHT = 0.22;
/** One full stride cycle per this many metres. */
const STRIDE = 0.9;
/** Seconds a change of pose eases over before joints follow their loops directly. */
const SETTLE_S = 0.9;
/** Lying on a bench: the figure tips back about its feet, lifted onto the bench top. */
const LIE_LIFT = 0.46;
const LIE_SHIFT = 0.5;
/** A napper takes this long to sit up before walking off. */
const NAP_RISE_S = 0.3;
/** A chat partner this close to their spot is there to talk to, in metres. */
const CHAT_NEAR = 0.4;
/** The head's centre, standing or seated, and lying on a bench (the lie turns it back about the feet). */
const HEAD_CENTRE = HIP_Y + HEAD_Y;
const NAP_HEAD: [number, number, number] = [0, LIE_LIFT, LIE_SHIFT - HEAD_CENTRE];
const NO_POINTER = { pointerEvents: "none" } as const;
/** "Needs you" bubbles always draw over the plain status lines. */
const ALERT_Z: [number, number] = [60, 31];
const BUBBLE_Z: [number, number] = [30, 0];
/** Each bubble reads the spacing of its own room's line of consoles (see BubbleSizing in World.tsx). */
const slotStyle = (axis: "x" | "z", row: number): CSSProperties =>
  ({
    "--bubble-row": row,
    "--bubble-run": `var(--bubble-run-${axis})`,
    "--bubble-rise": `var(--bubble-rise-${axis})`,
  }) as CSSProperties;
const SLOT_STYLE = { x: [slotStyle("x", 0), slotStyle("x", 1)], z: [slotStyle("z", 0), slotStyle("z", 1)] };

const HOLO = "#6FE7FF";

/** Each line's text width in em, measured in the page the first time it is shown. */
const TEXT_EM = new Map<string, number>();

function textEm(el: HTMLElement): number | null {
  const text = el.textContent ?? "";
  const known = TEXT_EM.get(text);
  if (known !== undefined) return known;
  const width = el.offsetWidth;
  const size = width ? parseFloat(getComputedStyle(el).fontSize) : 0;
  if (!size) return null;
  TEXT_EM.set(text, width / size);
  return width / size;
}

/** A status bubble's side padding in em, and its border plus a pixel for rounding (bridge.css). */
const BUBBLE_PAD_EM = 1.4;
const BUBBLE_EDGE_PX = 3;

/** The lounge replicator: a crew member who arrives there lights it until `until` (performance.now ms). */
export type ReplicatorSignal = { until: number };

const CHESS_TABLE = FURNITURE.find((f) => f.kind === "chess-table");
/** The reading tablet scales about its own middle (it is baked at this point in the body). */
const TABLET_AT: [number, number, number] = [0, 0.14, 0.2];
const TABLET_BACK: [number, number, number] = [0, -0.14, -0.2];

/** Joint angles and weights; each frame they ease toward a target set. */
type Joints = {
  legL: number;
  legR: number;
  armLx: number;
  armRx: number;
  armLz: number;
  armRz: number;
  headX: number;
  headY: number;
  headZ: number;
  bodyY: number;
  bodyX: number;
  leanX: number;
  bendZ: number;
  lie: number;
  breath: number;
};
const JOINTS: (keyof Joints)[] = [
  "legL",
  "legR",
  "armLx",
  "armRx",
  "armLz",
  "armRz",
  "headX",
  "headY",
  "headZ",
  "bodyY",
  "bodyX",
  "leanX",
  "bendZ",
  "lie",
  "breath",
];
const joints = (): Joints => ({
  legL: 0,
  legR: 0,
  armLx: 0.08,
  armRx: 0.08,
  armLz: -0.12,
  armRz: 0.12,
  headX: 0,
  headY: 0,
  headZ: 0,
  bodyY: 0,
  bodyX: 0,
  leanX: 0,
  bendZ: 0,
  lie: 0,
  breath: 0,
});

const smooth = (from: number, to: number, rate: number, dt: number) => from + (to - from) * Math.min(1, rate * dt);
/** 0..1 pulse that is on for part of every `period` seconds. */
const pulse = (t: number, period: number, width: number) => {
  const u = (t % period) / width;
  return u < 1 ? Math.sin(u * Math.PI) : 0;
};

type Props = {
  goal: CrewGoal;
  /** Station index: picks the look (hair, glasses, cap, skin) so it is stable. */
  look: number;
  /** False for away team extras, who type on a hand pad instead of a console. */
  hasDesk: boolean;
  focused: boolean;
  /** Bubble row and line: neighbours alternate rows so their bubbles don't sit on top of each other. */
  bubbleSlot: BubbleSlot;
  /** Shared: how much room each line of consoles has for its bubbles right now. */
  bubbleRoom: BubbleRoom;
  positions: Map<string, THREE.Vector3>;
  /** Shared by all crew, so figures leaving together file out one by one. */
  departures: Departures;
  /** Shared frame pacing: work and reactions ask for full rate, off-duty motion for idle-rate shadows. */
  pace: Pace;
  replicator: ReplicatorSignal;
  /** Finishes seen for this station: a new one plays a fist pump and a sparkle burst. */
  cheer: number;
  sparks: SparkBursts;
  onSelect: (station: string) => void;
};

function CrewMember({
  goal,
  look,
  hasDesk,
  focused,
  bubbleSlot,
  bubbleRoom,
  positions,
  departures,
  pace,
  replicator,
  cheer,
  sparks,
  onSelect,
}: Props) {
  const root = useRef<THREE.Group>(null);
  const lieRef = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const upper = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const lids = useRef<THREE.Mesh>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const item = useRef<THREE.Group>(null);
  const mug = useRef<THREE.Group>(null);
  const tablet = useRef<THREE.Group>(null);
  const pad = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const dots = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);

  const hologram = goal.pose === "hologram";
  const holdsMug = look % 3 === 0;
  const seed = look * 1.7 + 0.3;
  const role = propFor(goal.station);
  const hand = useMemo(() => propSide(goal.facing), [goal.facing]);
  const side = useMemo(() => (CHESS_TABLE ? chessSide(goal.pos, CHESS_TABLE.pos, CHESS_TABLE.facing) : 0), [goal.pos]);
  // Where a chat partner stands: the other spot of this chat pair.
  const partnerSpot = useMemo(() => {
    const mine = ACTIVITY_SPOTS.find((a) => a.kind === "chat" && a.pos[0] === goal.pos[0] && a.pos[1] === goal.pos[1]);
    return ACTIVITY_SPOTS.find((a) => a.id === mine?.pair)?.pos ?? null;
  }, [goal.pos]);

  const geo = useMemo(
    () => ({
      leg: legGeometry(),
      body: bodyGeometry(goal.division),
      arm: armGeometry(goal.division, looksFor(look).skin),
      head: headGeometry(look),
      lids: lidsGeometry(look),
      item: role ? propGeometry(role) : null,
    }),
    [goal.division, look, role],
  );

  const sim = useRef({
    pos: [goal.pos[0], goal.pos[1]] as Vec,
    path: [] as Vec[],
    yaw: restYaw(goal.pose, goal.facing),
    travel: goal.facing,
    phase: 0,
    walk: 0,
    keepRight: 0,
    /** Seconds to wait before setting off. */
    wait: 0,
    /** Facing and pose of the place the figure is resting at (the old goal until it leaves). */
    restFacing: restYaw(goal.pose, goal.facing),
    restPose: goal.pose as Pose,
    /** What the figure is doing ("walk", "turn" or a pose) and for how long. */
    mode: "" as string,
    since: 0,
    /** Carrying a cup from the replicator. */
    carrying: false,
    lit: false,
    cup: 0,
    prop: 0,
    tablet: 0,
    pad: 0,
    lids: 0,
    /** Seconds since this station last finished (Infinity: no fist pump playing). */
    cheer: Infinity,
    pump: { raise: 0, pump: 0 },
    j: joints(),
    aim: joints(),
    rep: { glow: false, reach: 0, cup: false },
    stretch: { up: 0, bend: 0 },
    world: new THREE.Vector3(goal.pos[0], 0, goal.pos[1]),
  });
  const [arrived, setArrived] = useState(true);
  const [hover, setHover] = useState(false);
  const hovered = useRef(false);

  // A finish: sparkles over the figure and a fist pump. This runs before the goal effect below,
  // which then holds the departure until the pump is done.
  const seenCheer = useRef(cheer);
  useEffect(() => {
    if (cheer === seenCheer.current) return;
    seenCheer.current = cheer;
    const s = sim.current;
    s.cheer = 0;
    fireBurst(sparks, s.world.x, s.world.z, performance.now());
  }, [cheer, sparks]);

  // A new goal: walk there from wherever the figure is now. Holograms simply appear. Called to
  // work, a figure gets up at once; others leaving together file out one by one. A finished
  // station pumps its fist first, and a napper sits up first.
  const [gx, gz] = goal.pos;
  const toWork = goal.pose === "sit";
  useEffect(() => {
    const s = sim.current;
    if (hologram) {
      s.pos = [gx, gz];
      s.path = [];
      return;
    }
    s.path = route(s.pos, [gx, gz]);
    const far = s.path.some((p) => Math.hypot(p[0] - s.pos[0], p[1] - s.pos[1]) > 1e-6);
    if (toWork) s.carrying = false;
    if (far) {
      s.wait = toWork ? 0 : departureDelay(departures, performance.now());
      if (s.cheer < CHEER_S) s.wait = Math.max(s.wait, CHEER_S - s.cheer);
      if (s.mode === "nap") s.wait = Math.max(s.wait, NAP_RISE_S);
    }
  }, [gx, gz, hologram, toWork, departures]);

  const holo = useMemo(
    () =>
      hologram
        ? new THREE.MeshBasicMaterial({ color: HOLO, transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false })
        : null,
    [hologram],
  );

  useEffect(() => () => holo?.dispose(), [holo]);
  useEffect(() => () => void positions.delete(goal.id), [positions, goal.id]);

  // Don't leave a pointer cursor behind if this figure goes away while hovered.
  useEffect(
    () => () => {
      if (hovered.current) document.body.style.cursor = "";
    },
    [],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const s = sim.current;

    let moving = false;
    if (s.wait > 0) s.wait -= dt;
    else if (s.path.length) {
      const step = stepAlong(s.path, s.pos, WALK_SPEED * dt);
      s.pos = step.pos;
      s.path = step.path;
      if (!Number.isNaN(step.heading)) {
        s.travel = step.heading;
        moving = true;
      }
      s.phase += ((WALK_SPEED * dt) / STRIDE) * Math.PI * 2;
    }
    if (s.path.length === 0) {
      s.restFacing = restYaw(goal.pose, goal.facing);
      s.restPose = goal.pose;
    }
    const pose = s.restPose;
    const target = moving ? s.travel : s.restFacing;
    s.yaw += turnTo(s.yaw, target) * Math.min(1, dt * (moving ? 12 : 7));
    s.walk = smooth(s.walk, moving ? 1 : 0, 10, dt);
    const settled = !moving && Math.abs(turnTo(s.yaw, s.restFacing)) < 0.15;
    s.keepRight = smooth(s.keepRight, moving && roomAt(s.pos) === null ? 1 : 0, 6, dt);

    let mode = moving ? "walk" : settled && s.wait <= 0 ? pose : s.mode === "walk" || s.mode === "" ? "turn" : s.mode;
    // About to leave a nap: sit up while waiting to set off, instead of sliding off lying down.
    if (mode === "nap" && s.path.length > 0) mode = "turn";
    if (mode !== s.mode) {
      // Leaving the replicator early: its glow stops with the figure.
      if (s.mode === "replicator" && s.lit) replicator.until = Math.min(replicator.until, performance.now());
      s.mode = mode;
      s.since = 0;
      s.lit = false;
    } else s.since += dt;
    const easing = s.since < SETTLE_S;

    // Walking, turning, or easing into a new pose: full rate when work moves the figure,
    // the idle rate with shadows at about 15 Hz for off-duty walks.
    if (moving || easing || s.walk > 0.01 || Math.abs(turnTo(s.yaw, target)) > 0.01) {
      markFigure(pace, performance.now(), onDutyMove(goal.pose, s.restPose));
    }

    // Keep right on the corridor: offset to the walker's right. The smoothed yaw sets the
    // direction, so the offset swings round corners instead of jumping.
    const off = KEEP_RIGHT * s.keepRight;
    const x = s.pos[0] - Math.cos(s.yaw) * off;
    const z = s.pos[1] + Math.sin(s.yaw) * off;
    s.world.set(x, 0, z);
    positions.set(goal.id, s.world);

    const nowArrived = !moving && s.path.length === 0;
    if (nowArrived !== arrived) setArrived(nowArrived);

    const g = root.current;
    if (!g) return;
    g.position.set(x, 0, z);
    g.rotation.y = s.yaw;

    /* ---- Targets for this frame ---- */
    const a = s.aim;
    const idle = Math.sin(t * 1.3 + seed) * 0.04;
    a.legL = 0;
    a.legR = 0;
    a.armLx = 0.08 + idle;
    a.armRx = 0.08 - idle;
    a.armLz = -0.12;
    a.armRz = 0.12;
    a.headX = 0;
    a.headY = 0;
    a.headZ = 0;
    a.bodyY = 0;
    a.bodyX = 0;
    a.leanX = 0;
    a.bendZ = 0;
    a.lie = 0;
    a.breath = 0;

    const posture = mode === pose ? postureOf(pose) : "standing";
    if (posture === "seated") {
      a.legL = -1.45;
      a.legR = -1.45;
    }
    let cupWanted = s.carrying;
    let speaking = false;
    if (s.cheer < CHEER_S + 1) s.cheer += dt;

    if (mode === "walk") {
      const swing = Math.sin(s.phase);
      a.legL = swing * 0.65;
      a.legR = -swing * 0.65;
      a.armLx = -swing * 0.55;
      a.armRx = s.carrying ? -0.9 : swing * 0.55;
      a.bodyY = Math.abs(swing) * 0.045;
      a.bodyX = 0.06;
    } else if (mode === pose) {
      switch (pose) {
        case "hologram":
          a.bodyY = 0.06 + Math.sin(t * 1.6 + seed) * 0.03;
          break;
        case "sit": {
          if (!hasDesk) {
            a.armLx = -0.85 + Math.sin(t * 9 + seed) * 0.05;
            a.armRx = -0.85 + Math.sin(t * 9 + seed + 1) * 0.05;
            a.armLz = 0;
            a.armRz = 0;
            a.headX = 0.1 + Math.sin(t * 2.2 + seed) * 0.04;
            break;
          }
          a.armLx = -1.12 + Math.max(0, Math.sin(t * 15 + seed)) * 0.16;
          a.armRx = -1.12 + Math.max(0, Math.sin(t * 15 + seed + Math.PI)) * 0.16;
          a.armLz = 0;
          a.armRz = 0;
          a.headX = 0.1 + Math.sin(t * 2.2 + seed) * 0.04;
          // Needs you: now and then the camera-side arm goes up and waves.
          const wave = goal.alert ? waveAt(t, seed) : 0;
          if (wave > 0) {
            const x = -1.12 + (-2.75 + 1.12) * wave;
            const z = hand * (0.3 + Math.sin(t * 9 + seed) * 0.32) * wave;
            if (hand === 1) {
              a.armRx = x;
              a.armRz = z;
            } else {
              a.armLx = x;
              a.armLz = z;
            }
            a.headX = 0.1 - 0.2 * wave;
            a.headY = 0.35 * hand * wave;
            markIdle(pace, performance.now());
            break;
          }
          if (role) {
            // Hold the role prop out beside the shoulder on the camera's side; every few seconds
            // lift it and look at it. The other hand keeps typing.
            const glance = pulse(t + seed * 3, 7, 2.6);
            const x = -1.3 - glance * 0.45 + Math.sin(t * 1.1 + seed) * 0.04;
            const z = (0.6 - glance * 0.15) * hand;
            if (hand === 1) {
              a.armRx = x;
              a.armRz = z;
            } else {
              a.armLx = x;
              a.armLz = z;
            }
            a.headX = 0.05 - glance * 0.1;
            a.headY = (0.2 + 0.3 * glance) * hand;
          }
          break;
        }
        case "sofa": {
          const sp = sip(t, seed);
          cupWanted = true;
          a.leanX = -0.12 + sp * 0.06;
          a.armRx = -0.55 - sp * 1.3;
          a.armRz = -0.12 - sp * 0.3;
          a.armLx = -0.4;
          a.armLz = 0.08;
          a.headX = -0.18 * sp;
          const gate = Math.max(0, Math.sin(t * 0.23 + seed * 1.7));
          a.headY = Math.sin(t * 0.5 + seed) * 0.6 * gate * gate * (1 - sp);
          break;
        }
        case "replicator": {
          const step = replicatorStep(s.since, s.rep);
          if (step.glow && !s.lit) {
            s.lit = true;
            replicator.until = Math.max(replicator.until, performance.now() + REPLICATOR_GLOW_S * 1000);
          }
          if (step.cup) s.carrying = true;
          cupWanted = s.carrying;
          const sp = s.carrying && !step.reach ? sip(t, seed) : 0;
          a.armRx = step.reach > 0 ? -0.2 - step.reach * 1.55 : s.carrying ? -0.75 - sp * 1.1 : a.armRx;
          a.armRz = s.carrying ? -0.1 - sp * 0.3 : 0.05;
          a.headX = step.glow ? -0.12 : -0.15 * sp;
          if (step.reach > 0) markIdle(pace, performance.now());
          break;
        }
        case "chess": {
          const reach = chessReach(t, side);
          a.leanX = 0.14 + reach * 0.08;
          a.armRx = -0.55 - reach * 0.85;
          a.armRz = -0.05 - reach * 0.22;
          a.armLx = -0.75;
          a.armLz = 0.12;
          a.headX = 0.32;
          a.headZ = Math.sin(t * 0.4 + seed) * 0.1 * (1 - reach);
          break;
        }
        case "reading": {
          const flick = pulse(t + seed * 2, 5.5, 0.7);
          a.leanX = 0.06;
          a.armLx = -0.95;
          a.armLz = 0.35;
          a.armRx = -0.95 - flick * 0.25;
          a.armRz = -0.35 + flick * 0.4;
          a.headX = 0.32 + Math.sin(t * 0.7 + seed) * 0.03;
          a.headY = Math.sin(t * 0.45 + seed) * 0.08;
          break;
        }
        case "window":
          a.armLx = 0.42;
          a.armRx = 0.42;
          a.armLz = 0.3;
          a.armRz = -0.3;
          a.headX = -0.08;
          a.headY = Math.sin(t * 0.32 + seed) * 0.4;
          a.bendZ = Math.sin(t * 0.6 + seed) * 0.025;
          break;
        case "chat": {
          // Only talk once the partner has arrived at their spot.
          const partner = goal.pairWith ? positions.get(goal.pairWith) : undefined;
          const there =
            partner !== undefined &&
            partnerSpot !== null &&
            Math.hypot(partner.x - partnerSpot[0], partner.z - partnerSpot[1]) < CHAT_NEAR;
          speaking = there && chatSpeaking(t, goal.station, goal.pairWith);
          if (speaking) {
            a.armLx = -0.45 + Math.sin(t * 3.1 + seed) * 0.25;
            a.armLz = -0.3 + Math.sin(t * 2.3 + seed) * 0.12;
            if (!s.carrying) {
              a.armRx = -0.3 + Math.sin(t * 2.6 + seed + 1) * 0.2;
              a.armRz = 0.25;
            }
            a.headX = Math.sin(t * 4.5 + seed) * 0.06;
            a.headZ = Math.sin(t * 1.7 + seed) * 0.08;
          } else {
            a.headX = Math.max(0, Math.sin(t * 2.4 + seed)) * 0.14;
            a.headZ = 0.1;
          }
          if (s.carrying) a.armRx = -0.75;
          break;
        }
        case "stretch": {
          const st = stretchPose(t, seed, s.stretch);
          // Arms on the way up or down: keep the shadow with them.
          if (st.up > 0.001 && st.up < 0.999) markIdle(pace, performance.now());
          a.armLx = 0.08 + st.up * -3.03;
          a.armRx = 0.08 + st.up * -3.03;
          a.armLz = -0.12 - st.up * 0.18;
          a.armRz = 0.12 + st.up * 0.18;
          a.bendZ = st.bend * 0.3;
          a.bodyY = st.up * 0.03;
          a.headX = -0.2 * st.up;
          break;
        }
        case "nap": {
          a.lie = 1;
          a.armLx = -0.35;
          a.armRx = -0.35;
          a.armLz = 0.45;
          a.armRz = -0.45;
          a.headX = 0.3;
          a.headY = 0.3;
          a.breath = Math.sin(t * 1.15 + seed);
          break;
        }
        case "lounge": {
          a.bendZ = Math.sin(t * 1.3 + seed) * 0.035;
          if (holdsMug) {
            cupWanted = true;
            a.armRx = -0.95 - sip(t, seed) * 0.7;
          }
          const gate = Math.max(0, Math.sin(t * 0.23 + seed * 1.7));
          a.headY = Math.sin(t * 0.5 + seed) * 0.7 * gate * gate;
          break;
        }
      }
      if (s.carrying && !keepsCup(pose)) s.carrying = false;
      cupWanted = cupWanted && (s.carrying || pose === "sofa" || pose === "lounge");
    }
    if (mode !== pose && mode !== "walk") cupWanted = s.carrying;

    // A finish: the camera-side fist goes up and pumps twice, wherever the figure is resting.
    if (s.cheer < CHEER_S && mode !== "walk") {
      const fp = fistPump(s.cheer, s.pump);
      if (fp.raise > 0) {
        const x = -0.3 - fp.raise * 2.35 + fp.pump * 0.45;
        const z = hand * 0.12 * fp.raise;
        if (hand === 1) {
          a.armRx = x;
          a.armRz = z;
        } else {
          a.armLx = x;
          a.armLz = z;
        }
        a.headX = -0.18 * fp.raise;
      }
      markCrew(pace, performance.now());
    }

    /* ---- Ease joints toward the targets ---- */
    const j = s.j;
    const rate = easing ? (mode === "walk" ? 12 : 7) : 40;
    for (let i = 0; i < JOINTS.length; i++) {
      const k = JOINTS[i];
      j[k] = smooth(j[k], a[k], rate, dt);
    }
    // The cup and role prop pop in and out with a quick scale.
    s.cup = smooth(s.cup, cupWanted ? 1 : 0, 9, dt);
    const showProp = mode === "sit" && hasDesk && role !== null;
    s.prop = smooth(s.prop, showProp ? 1 : 0, 9, dt);

    /* ---- Apply ---- */
    if (lieRef.current) {
      lieRef.current.rotation.x = (-Math.PI / 2) * j.lie;
      lieRef.current.position.set(0, LIE_LIFT * j.lie, LIE_SHIFT * j.lie);
    }
    if (body.current) {
      body.current.position.y = j.bodyY;
      body.current.rotation.x = j.bodyX;
    }
    if (upper.current) {
      upper.current.rotation.x = j.leanX;
      upper.current.rotation.z = j.bendZ;
      upper.current.scale.z = 1 + j.breath * 0.035 * j.lie;
      upper.current.position.y = HIP_Y + j.breath * 0.006 * j.lie;
    }
    if (legL.current && legR.current) {
      legL.current.rotation.x = j.legL;
      legR.current.rotation.x = j.legR;
    }
    if (armL.current && armR.current) {
      armL.current.rotation.set(j.armLx, 0, j.armLz);
      armR.current.rotation.set(j.armRx, 0, j.armRz);
    }
    if (head.current) head.current.rotation.set(j.headX, j.headY, j.headZ);
    // Eyelids, the reading tablet and the hand pad ease in and out like the mug.
    s.lids = smooth(s.lids, j.lie > 0.6 ? 1 : 0, 9, dt);
    s.tablet = smooth(s.tablet, mode === "reading" ? 1 : 0, 9, dt);
    s.pad = smooth(s.pad, !hasDesk && mode === "sit" ? 1 : 0, 9, dt);
    if (lids.current) {
      lids.current.visible = s.lids > 0.02;
      lids.current.scale.set(1, Math.max(0.001, s.lids), 1);
    }
    // Hand-held things stay upright whatever the arm does (a sip tips the mug a little).
    if (mug.current) {
      mug.current.visible = s.cup > 0.02;
      mug.current.scale.setScalar(Math.max(0.001, s.cup));
      const tip = pose === "sofa" || pose === "replicator" || pose === "lounge" ? Math.max(0, -0.9 - j.armRx) * 0.5 : 0;
      mug.current.rotation.set(-j.armRx - tip, 0, -j.armRz, "ZYX");
    }
    if (item.current) {
      item.current.visible = s.prop > 0.02;
      item.current.scale.setScalar(Math.max(0.001, s.prop));
      if (hand === 1) item.current.rotation.set(-j.armRx, 0, -j.armRz, "ZYX");
      else item.current.rotation.set(-j.armLx, 0, -j.armLz, "ZYX");
    }
    if (tablet.current) {
      tablet.current.visible = s.tablet > 0.02;
      tablet.current.scale.setScalar(Math.max(0.001, s.tablet));
    }
    if (pad.current) {
      pad.current.visible = s.pad > 0.02;
      pad.current.scale.setScalar(Math.max(0.001, s.pad));
    }
    const line = status.current;
    if (line) {
      const [full, word] = line.querySelectorAll<HTMLElement>(".crew-bubble span");
      const fullEm = textEm(full);
      const wordEm = textEm(word);
      if (fullEm !== null && wordEm !== null) {
        const { em } = bubbleRoom;
        const around = BUBBLE_PAD_EM * em + BUBBLE_EDGE_PX;
        const { hold, grow } = bubbleRoom[bubbleSlot.axis];
        const form = line.dataset.form as BubbleForm;
        const next = bubbleForm(form, { full: fullEm * em + around, word: wordEm * em + around }, hold, grow);
        if (next !== form) line.dataset.form = next;
      }
    }
    if (dots.current) {
      const quiet = !speaking;
      if (dots.current.dataset.quiet !== String(quiet)) {
        dots.current.dataset.quiet = String(quiet);
        dots.current.classList.toggle("crew-dots--quiet", quiet);
      }
    }
    if (holo) {
      const dip = Math.sin(t * 23 + seed) * Math.sin(t * 3.1 + seed) > 0.8 ? 0.16 : 0;
      holo.opacity = 0.34 + Math.sin(t * 9 + seed) * 0.05 - dip;
    }
    if (ring.current) {
      ring.current.visible = hover || focused;
      const pulseRing = focused ? 1 + Math.sin(t * 4) * 0.08 : 1;
      ring.current.scale.setScalar(pulseRing);
    }
  });

  const mat = holo ?? (hover ? FIGURE_HOVER : FIGURE_MATERIAL);
  const shadow = !hologram;
  const heldItem = geo.item && (
    <group ref={item} position={[0, -0.27, 0.02]} visible={false}>
      <mesh geometry={geo.item} material={mat} />
    </group>
  );

  const select = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    onSelect(goal.station);
  };

  // Away team extras share the lead's status, so only the lead shows it.
  // Until the walk starts, the figure still stands at the old goal: no bubble there.
  const atGoal = sim.current.pos[0] === gx && sim.current.pos[1] === gz;
  const resting = arrived && atGoal && !hologram;
  const showBubble = resting && goal.id === goal.station && (goal.bubble || goal.alert);
  const chatting = resting && goal.pose === "chat";
  const napping = resting && goal.pose === "nap";

  return (
    <group ref={root} scale={TOY_SCALE}>
      {hologram && <GlowDisc color={HOLO} size={1.1} opacity={0.7} />}
      <mesh
        ref={ring}
        geometry={RING}
        material={focused ? RING_FOCUS : RING_HOVER}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.015, 0]}
        visible={false}
      />
      <mesh
        geometry={napping ? HIT_NAP : HIT}
        material={HIT_MATERIAL}
        position={napping ? [0, 0.45, -0.15] : [0, 0.62, 0]}
        onClick={select}
        onPointerOver={(e) => {
          e.stopPropagation();
          hovered.current = true;
          setHover(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          hovered.current = false;
          setHover(false);
          document.body.style.cursor = "";
        }}
      />
      <group ref={lieRef}>
        <group ref={body}>
          <group ref={legL} position={[-LEG_X, LEG_Y, 0]}>
            <mesh geometry={geo.leg} material={mat} castShadow={shadow} />
          </group>
          <group ref={legR} position={[LEG_X, LEG_Y, 0]}>
            <mesh geometry={geo.leg} material={mat} castShadow={shadow} />
          </group>
          <group ref={upper} position={[0, HIP_Y, 0]}>
            <mesh geometry={geo.body} material={mat} castShadow={shadow} />
            <group ref={armL} position={[-SHOULDER_X, SHOULDER_Y, 0]}>
              <mesh geometry={geo.arm} material={mat} castShadow={shadow} />
              {hand === -1 && heldItem}
            </group>
            <group ref={armR} position={[SHOULDER_X, SHOULDER_Y, 0]}>
              <mesh geometry={geo.arm} material={mat} castShadow={shadow} />
              {hand === 1 && heldItem}
              <group ref={mug} position={[0, -0.3, 0.05]} visible={false}>
                <mesh geometry={MUG} material={mat} />
              </group>
            </group>
            <group ref={tablet} position={TABLET_AT} visible={false}>
              <mesh geometry={READING_TABLET} material={mat} position={TABLET_BACK} />
            </group>
            <mesh ref={pad} geometry={PAD} material={PAD_MATERIAL} position={[0, 0.13, 0.3]} rotation={[0.5, 0, 0]} visible={false} />
            <group ref={head} position={[0, HEAD_Y, 0]}>
              <mesh geometry={geo.head} material={mat} castShadow={shadow} />
              <mesh ref={lids} geometry={geo.lids} material={mat} visible={false} />
            </group>
          </group>
        </group>
      </group>
      {/* Bubbles hang from the head centre; .crew-tag lifts them clear of the head (bridge.css). */}
      {showBubble && (
        <Html position={[0, HEAD_CENTRE, 0]} zIndexRange={goal.alert ? ALERT_Z : BUBBLE_Z} style={NO_POINTER}>
          <div className="crew-tag" style={SLOT_STYLE[bubbleSlot.axis][bubbleSlot.row] ?? SLOT_STYLE.x[0]}>
            {goal.alert ? (
              <div className="crew-bubble crew-bubble--alert">
                <span className="crew-alert" aria-hidden="true">!</span>
                {goal.bubble && <span>{goal.bubble}</span>}
              </div>
            ) : (
              // Three forms, one shown (data-form, set each frame). The dots until the first one.
              <div ref={status} className="crew-status" data-form="dots">
                <div className="crew-bubble">
                  <span className="crew-bubble-text">{goal.bubble}</span>
                  <span className="crew-bubble-word" aria-hidden="true">
                    {bubbleWord(goal.bubble ?? "")}
                  </span>
                </div>
                <div className="crew-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
          </div>
        </Html>
      )}
      {chatting && (
        <Html position={[0.18, HEAD_CENTRE, 0]} zIndexRange={[20, 0]} style={NO_POINTER}>
          <div className="crew-tag">
            <div ref={dots} className="crew-dots crew-dots--quiet" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>
        </Html>
      )}
      {napping && (
        <Html position={NAP_HEAD} zIndexRange={[20, 0]} style={NO_POINTER}>
          <div className="crew-tag">
            <div className="crew-z" aria-hidden="true">
              <span>z</span>
              <span>z</span>
              <span>Z</span>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

// Polls hand every figure a fresh goal object; only a figure whose own goal changed re-renders.
export default memo(CrewMember, sameCrewProps);
