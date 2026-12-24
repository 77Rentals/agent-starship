import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { STATIONS } from "../stations";
import type { CrewGoal } from "./crew";
import { CONSOLES, roomAt, type RoomKey } from "./layout";
import Ship, { type ConsoleState } from "./Ship";
import Space from "./props/Space";
import type { ShuttleOffset, ShuttleState } from "./props/ShuttleBay";
import { SHIP_BOUNDS } from "./dimensions";
import { FOCUS_ZOOM, FULL_TURN, fitZoom, zoomLimits } from "./fit";
import {
  AZIMUTH,
  ELEVATION,
  FIT_BOX,
  FIT_CENTER,
  azimuthFor,
  clampTarget,
  fitMarginFor,
  dragKind,
  inputCancels,
  keyPan,
  panKeyOf,
  panStep,
  restoreRadius,
  roomFrame,
  shouldPanFromKey,
} from "./camera";
import CrewMember, { type ReplicatorSignal } from "./CrewMember";
import Sparkles from "./Sparkles";
import { createBursts } from "./bursts";
import { turnTo, type Departures } from "./walk";
import { onContextLoss } from "./webgl";
import { IDLE_FRAME_MS, createPace, markCamera, paceFlags, renderPlan, type Pace } from "./pace";
import {
  bubbleGap,
  bubbleGrowLimit,
  bubbleLimit,
  bubbleRows,
  bubbleScale,
  bubbleSpacingInto,
  createBubbleRoom,
  createZoomView,
  zoomRatio,
  type BubbleRoom,
  type BubbleSlot,
  type BubbleSpan,
  type ZoomView,
} from "./closeup";
import RoomSigns from "./props/RoomSigns";

export type WorldProps = {
  goals: CrewGoal[];
  /** Station key to fly the camera to, or null for the whole ship. */
  focusId: string | null;
  onSelect: (stationKey: string) => void;
  /** Slow automatic orbit for screen recording. */
  filmMode: boolean;
  /**
   * Called if the browser drops the WebGL context. Without it, World throws so an
   * error boundary (see WorldBoundary) can swap in the 2D deck.
   */
  onContextLost?: () => void;
  /** Night on board (19:00 to 06:00 ship time, see isNight in props/logic.ts): dimmer rooms, brighter windows. */
  night?: boolean;
  /** The lounge replicator glows while someone fetches a drink. */
  replicatorActive?: boolean;
  /** The shuttle sits in the bay or is out on a mission. */
  shuttle?: ShuttleState;
  /** Lift-off offset for the shuttle while it leaves or lands. */
  shuttleOffset?: ShuttleOffset;
  /** Short text across the bridge viewscreen. */
  viewscreenText?: string;
  /** Finishes seen per station: when a station's number goes up, its figure celebrates. */
  cheers?: Record<string, number>;
  /** Station key of the crew member the camera follows as they walk, or null. */
  followId?: string | null;
  /** Following ended on the ship's side: manual camera input, a room double-click or the figure leaving. */
  onFollowEnd?: () => void;
  /** Fly the camera to frame this room; a new nonce flies again. */
  jumpTo?: { room: RoomKey; nonce: number } | null;
  /** A new number returns the camera to the fitted start view. */
  resetNonce?: number;
};

const SPACE = "#0B1026";
const DISTANCE = 80;
const CENTER = new THREE.Vector3(...FIT_CENTER);
const START_TARGET = CENTER.toArray();
/** Film mode orbit: radians per second (about 86 s per turn, whatever the frame rate). */
const FILM_SPIN = (0.7 * Math.PI * 2) / 60;
const UP = new THREE.Vector3(0, 1, 0);
const CAMERA_UP = new THREE.Vector3();
const CAMERA_RIGHT = new THREE.Vector3();
/** Keyboard pan speed: this share of the visible width per second. */
const KEY_PAN_SPEED = 0.6;
/** Two taps on the floor this close (ms, metres) fly into the room. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_M = 1;
const MOUSE_BUTTONS = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const TOUCHES = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

function cameraOffset(azimuth = AZIMUTH): THREE.Vector3 {
  return new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(ELEVATION),
    Math.sin(ELEVATION),
    Math.cos(azimuth) * Math.cos(ELEVATION),
  ).multiplyScalar(DISTANCE);
}

/** The sun: up and to the south west of the ship's centre, aimed at the origin (its default target). */
const SUN: [number, number, number] = [CENTER.x - 10, 24, CENTER.z + 14];

/**
 * The sun's shadow box, fitted round the ship's corners as the sun sees them (with a little
 * room), so a longer ship never runs out of shadows at the bow or the stern.
 */
const SHADOW_BOX = (() => {
  const eye = new THREE.OrthographicCamera();
  eye.position.set(...SUN);
  eye.lookAt(0, 0, 0);
  eye.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (const x of [FIT_BOX.minX, FIT_BOX.maxX]) {
    for (const y of [FIT_BOX.minY, FIT_BOX.maxY]) {
      for (const z of [FIT_BOX.minZ, FIT_BOX.maxZ]) {
        p.set(x, y, z).applyMatrix4(eye.matrixWorldInverse);
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        bottom = Math.min(bottom, p.y);
        top = Math.max(top, p.y);
      }
    }
  }
  const pad = 0.5;
  return { left: left - pad, right: right + pad, top: top + pad, bottom: bottom - pad };
})();

// Canvas options live outside the component so a re-render never resets the camera.
const CAMERA = { position: CENTER.clone().add(cameraOffset()).toArray(), zoom: 20, near: 0.1, far: 400 };
const GL = { antialias: true, powerPreference: "default" as const };

/** Where the camera is gliding: after the focused station, or to a fixed point (room jump, reset, back out). */
type Glide = { kind: "focus" } | { kind: "point"; to: THREE.Vector3 };

type RigProps = {
  focusId: string | null;
  positions: Map<string, THREE.Vector3>;
  filmMode: boolean;
  followId: string | null;
  onFollowEnd?: () => void;
  jumpTo: { room: RoomKey; nonce: number } | null;
  resetNonce: number;
  /** Arrow keys and WASD pan the deck (off in film mode and while the ship is out of sight). */
  keys: boolean;
  /** Set by the rig: flies to a room, for a double click on its floor. */
  flyRef: MutableRefObject<((room: RoomKey) => void) | null>;
  pace: Pace;
  /** Gets the fitted zoom, for the close-up details (room signs, bubble sizes). */
  view: ZoomView;
};

function CameraRig({ focusId, positions, filmMode, followId, onFollowEnd, jumpTo, resetNonce, keys, flyRef, pace, view }: RigProps) {
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const zoomGoal = useRef<number | null>(null);
  const fit = useRef(1);
  const base = useRef<number | null>(null);
  const glide = useRef<Glide | null>(null);
  /** Camera angles to turn back to on a reset: azimuth and polar angle. */
  const turn = useRef<{ theta: number; phi: number } | null>(null);
  const held = useMemo(() => new Set<string>(), []);
  const azimuth = azimuthFor(size.width / size.height);
  const goal = useMemo(() => new THREE.Vector3(), []);
  const delta = useMemo(() => new THREE.Vector3(), []);
  const offset = useMemo(() => new THREE.Vector3(), []);

  const latest = useRef({ filmMode, focusId, followId, onFollowEnd, azimuth });
  latest.current = { filmMode, focusId, followId, onFollowEnd, azimuth };
  // Following stops once per followed figure, however many inputs arrive before the shell catches up.
  const endedFor = useRef<string | null>(null);
  const endFollow = useCallback(() => {
    const id = latest.current.followId;
    if (!id || endedFor.current === id) return;
    endedFor.current = id;
    latest.current.onFollowEnd?.();
  }, []);

  /** Manual camera input stops what the camera was doing on its own (see inputCancels). */
  const takeOver = useCallback((kind: "rotate" | "move") => {
    if (latest.current.filmMode) return;
    const cancel = inputCancels(kind);
    if (cancel.turn) turn.current = null;
    if (cancel.glide) glide.current = null;
    if (cancel.zoom) zoomGoal.current = null;
    if (cancel.follow) endFollow();
  }, [endFollow]);

  const zoomRange = (z: number) => {
    const range = zoomLimits(fit.current);
    return Math.max(range.min, Math.min(range.max, z));
  };
  const currentAzimuth = () => {
    if (!controls) return azimuth;
    offset.copy(camera.position).sub(controls.target);
    return Math.atan2(offset.x, offset.z);
  };
  /** Moves the target and the camera together over the floor, kept over the ship. */
  const shiftTarget = (dx: number, dz: number) => {
    if (!controls) return;
    const t = controls.target;
    const [x, z] = clampTarget(t.x + dx, t.z + dz);
    camera.position.x += x - t.x;
    camera.position.z += z - t.z;
    t.x = x;
    t.z = z;
  };

  // Swing the camera when the screen turns between wide and tall.
  useEffect(() => {
    if (!controls || base.current === azimuth) return;
    base.current = azimuth;
    camera.position.copy(controls.target).add(cameraOffset(azimuth));
    camera.lookAt(controls.target);
    controls.update();
  }, [azimuth, camera, controls]);

  const spin = (angle: number) => {
    if (!controls) return;
    offset.copy(camera.position).sub(controls.target).applyAxisAngle(UP, angle);
    camera.position.copy(controls.target).add(offset);
    camera.lookAt(controls.target);
  };

  // Fit the whole ship on first layout (snapping, so the first frame already shows all of it).
  // A resize keeps the zoom relative to the fit, so a phone's address bar never resets the view.
  // Film mode fits the ship at every angle of its orbit.
  const fitFor = useRef("");
  useEffect(() => {
    const before = fit.current;
    fit.current = filmMode
      ? fitZoom(size.width, size.height, FIT_BOX, FIT_CENTER, FULL_TURN, ELEVATION)
      : fitZoom(size.width, size.height, FIT_BOX, FIT_CENTER, [azimuth], ELEVATION, fitMarginFor(size.width / size.height));
    view.fit = fit.current;
    const range = zoomLimits(fit.current);
    if (controls) {
      controls.minZoom = range.min;
      controls.maxZoom = range.max;
    }
    const frame = `${size.width}x${size.height}`;
    if (fitFor.current === frame) return;
    if (fitFor.current === "") {
      camera.zoom = fit.current * (latest.current.focusId ? FOCUS_ZOOM : 1);
      zoomGoal.current = null;
    } else {
      const ratio = fit.current / before;
      camera.zoom = Math.max(range.min, Math.min(range.max, camera.zoom * ratio));
      if (zoomGoal.current !== null) zoomGoal.current *= ratio;
    }
    fitFor.current = frame;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, controls, azimuth, filmMode, view]);

  // Entering or leaving film mode: back to the ship centre (or the focus) at the new fit. Leaving
  // also turns back to the start angle, wherever the orbit stopped.
  const filmBefore = useRef(filmMode);
  useEffect(() => {
    if (filmBefore.current === filmMode) return;
    filmBefore.current = filmMode;
    const focus = latest.current.focusId;
    glide.current = focus ? { kind: "focus" } : { kind: "point", to: CENTER };
    turn.current = filmMode ? null : { theta: latest.current.azimuth, phi: Math.PI / 2 - ELEVATION };
    zoomGoal.current = fit.current * (focus ? FOCUS_ZOOM : 1);
  }, [filmMode]);

  // A station opens: glide to it. It lets go: back out, unless the camera was moved by hand since.
  useEffect(() => {
    if (latest.current.filmMode) {
      zoomGoal.current = fit.current * (focusId ? FOCUS_ZOOM : 1);
      return;
    }
    if (focusId) {
      if (latest.current.followId === focusId) return;
      glide.current = { kind: "focus" };
      turn.current = null;
      zoomGoal.current = fit.current * FOCUS_ZOOM;
    } else if (glide.current?.kind === "focus") {
      glide.current = { kind: "point", to: CENTER };
      zoomGoal.current = fit.current;
    }
  }, [focusId]);

  // Following: the figure leads from now on, closing in to the focus zoom if the view is wider.
  useEffect(() => {
    if (!followId) return;
    endedFor.current = null;
    glide.current = null;
    turn.current = null;
    const range = zoomLimits(fit.current);
    const near = Math.min(range.max, fit.current * FOCUS_ZOOM);
    if (camera.zoom < near) zoomGoal.current = near;
    invalidate();
  }, [followId, camera, invalidate]);

  flyRef.current = (room: RoomKey) => {
    const f = roomFrame(room, size.width / size.height, currentAzimuth());
    glide.current = { kind: "point", to: new THREE.Vector3(...f.target) };
    turn.current = null;
    zoomGoal.current = zoomRange(fit.current * f.zoom);
    invalidate();
  };

  // A new nonce flies again, even to the same room; a remount does not replay the last jump.
  const jumpSeen = useRef(jumpTo?.nonce ?? 0);
  useEffect(() => {
    if (!jumpTo || jumpSeen.current === jumpTo.nonce) return;
    jumpSeen.current = jumpTo.nonce;
    flyRef.current?.(jumpTo.room);
  }, [jumpTo, flyRef]);

  const resetSeen = useRef(resetNonce);
  useEffect(() => {
    if (resetSeen.current === resetNonce) return;
    resetSeen.current = resetNonce;
    glide.current = { kind: "point", to: CENTER };
    turn.current = { theta: azimuth, phi: Math.PI / 2 - ELEVATION };
    zoomGoal.current = fit.current;
    invalidate();
  }, [resetNonce, azimuth, invalidate]);

  // The target stays over the ship whatever the controls do (pan, zoom to the pointer), and the
  // camera stays at its distance (see restoreRadius).
  useEffect(() => {
    if (!controls) return;
    const clamp = () => {
      const t = controls.target;
      const [x, z] = clampTarget(t.x, t.z);
      if (x !== t.x || z !== t.z) {
        camera.position.x += x - t.x;
        camera.position.z += z - t.z;
        t.x = x;
        t.z = z;
      }
      restoreRadius(camera.position, t, DISTANCE);
    };
    controls.addEventListener("change", clamp);
    return () => controls.removeEventListener("change", clamp);
  }, [controls, camera]);

  // A real drag, a wheel turn or a pinch is manual input (see dragKind). The pointer resting over
  // the ship also lets the arrow keys pan whatever has the focus.
  const pointerOver = useRef(false);
  useEffect(() => {
    const el = gl.domElement;
    const downs = new Map<number, { x: number; y: number; button: number; modified: boolean }>();
    const onDown = (e: PointerEvent) =>
      downs.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, modified: e.shiftKey || e.ctrlKey || e.metaKey });
    const onMove = (e: PointerEvent) => {
      const d = downs.get(e.pointerId);
      if (!d) return;
      const kind = dragKind({
        pointerType: e.pointerType,
        pointers: downs.size,
        button: d.button,
        modified: d.modified,
        dx: e.clientX - d.x,
        dy: e.clientY - d.y,
      });
      if (kind !== "none") takeOver(kind);
    };
    const onUp = (e: PointerEvent) => downs.delete(e.pointerId);
    const onWheel = () => takeOver("move");
    // The canvas lets the page scroll with one finger (touch-action: pan-y); two fingers belong to the ship.
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2 && e.cancelable) e.preventDefault();
    };
    const onEnter = () => (pointerOver.current = true);
    const onLeave = () => (pointerOver.current = false);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("wheel", onWheel);
    };
  }, [gl, takeOver]);

  useEffect(() => {
    if (!keys) {
      held.clear();
      return;
    }
    const onDown = (e: KeyboardEvent) => {
      if (!shouldPanFromKey(e, document.activeElement, pointerOver.current)) return;
      const k = panKeyOf(e.key) as string;
      e.preventDefault();
      if (held.has(k)) return;
      held.add(k);
      takeOver("move");
      invalidate();
    };
    const onUp = (e: KeyboardEvent) => {
      const k = panKeyOf(e.key);
      if (k) held.delete(k);
    };
    const clear = () => held.clear();
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", clear);
      held.clear();
    };
  }, [keys, held, takeOver, invalidate]);

  useFrame((_, rawDt) => {
    if (!controls) return;
    const dt = Math.min(rawDt, 0.1);
    let moved = zoomGoal.current !== null;
    let to: THREE.Vector3 | null = null;
    let rate = 3;
    const g = glide.current;
    if (filmMode || g?.kind === "focus") {
      const focused = focusId ? positions.get(focusId) : undefined;
      const console = focusId ? CONSOLES[focusId] : undefined;
      if (focused) to = goal.set(focused.x, 0.6, focused.z);
      else if (console) to = goal.set(console.pos[0], 0.6, console.pos[1]);
      else to = goal.copy(CENTER);
    } else if (followId) {
      const followed = positions.get(followId);
      if (followed) {
        to = goal.set(followed.x, 0.6, followed.z);
        rate = 4;
      } else endFollow();
    } else if (g) {
      to = g.to;
    }
    if (!filmMode && held.size > 0) {
      const [kx, kz] = keyPan(held);
      if (kx || kz) {
        const [px, pz] = panStep(currentAzimuth(), kx, kz);
        const step = ((camera.right - camera.left) / camera.zoom) * KEY_PAN_SPEED * dt;
        shiftTarget(px * step, pz * step);
        moved = true;
      }
    }
    if (to) {
      delta.copy(to).sub(controls.target).multiplyScalar(Math.min(1, dt * rate));
      if (delta.lengthSq() > 1e-8) {
        controls.target.y += delta.y;
        camera.position.y += delta.y;
        shiftTarget(delta.x, delta.z);
      }
      // The last centimetre of a glide is invisible, so it no longer counts as moving.
      if (to.distanceToSquared(controls.target) > 1e-4) moved = true;
      else if (g?.kind === "point" && !filmMode && !followId) glide.current = null;
    }
    if (filmMode) {
      spin(dt * FILM_SPIN);
      moved = true;
    } else if (turn.current) {
      offset.copy(camera.position).sub(controls.target);
      const r = offset.length();
      const theta = Math.atan2(offset.x, offset.z);
      const phi = Math.acos(Math.max(-1, Math.min(1, offset.y / r)));
      const dTheta = turnTo(theta, turn.current.theta);
      const dPhi = turn.current.phi - phi;
      const k = Math.abs(dTheta) < 0.003 && Math.abs(dPhi) < 0.003 ? 1 : Math.min(1, dt * 3);
      // An orthographic view looks the same from any distance, so the start distance comes back at once.
      offset.setFromSphericalCoords(DISTANCE, phi + dPhi * k, theta + dTheta * k);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
      if (k === 1) turn.current = null;
      moved = true;
    }
    if (moved) markCamera(pace, performance.now());
    if (zoomGoal.current !== null) {
      camera.zoom += (zoomGoal.current - camera.zoom) * Math.min(1, dt * 3);
      if (Math.abs(camera.zoom - zoomGoal.current) < 0.01) {
        camera.zoom = zoomGoal.current;
        zoomGoal.current = null;
      }
      camera.updateProjectionMatrix();
    }
  });

  return null;
}

/** Writes a CSS variable on `el` when its number changes; null removes it. */
function putVar(el: HTMLElement, seen: Map<string, number | null>, name: string, value: number | null, unit: string) {
  if (seen.get(name) === value) return;
  seen.set(name, value);
  if (value === null) el.style.removeProperty(name);
  else el.style.setProperty(name, `${value}${unit}`);
}

const BUBBLE_AXES = ["x", "z"] as const;
/** Reused every frame the camera moves, so spacing allocates nothing. */
const SPAN: BubbleSpan = { run: 0, rise: 0, max: null };

/**
 * Sizes and spaces the crew bubbles from the camera: CSS variables on the world's frame, which
 * holds the bubbles, written only when they change (see bridge.css, .crew-tag).
 */
function BubbleSizing({ host, view, room }: { host: RefObject<HTMLDivElement>; view: ZoomView; room: BubbleRoom }) {
  const seen = useRef(new Map<string, number | null>());
  const lastCamera = useRef({ zoom: Number.NaN, fit: Number.NaN, q: new THREE.Quaternion() });
  // The close-up bubble font (--bubble-font, wider on phones), re-read when the view is refitted.
  const font = useRef(0);
  useFrame(({ camera }) => {
    const el = host.current;
    if (!el) return;
    // A still camera (every idle frame) changes nothing.
    const l = lastCamera.current;
    if (camera.zoom === l.zoom && view.fit === l.fit && camera.quaternion.equals(l.q)) return;
    if (l.fit !== view.fit || !font.current) {
      font.current = parseFloat(getComputedStyle(el).getPropertyValue("--bubble-font")) || 0;
    }
    l.zoom = camera.zoom;
    l.fit = view.fit;
    l.q.copy(camera.quaternion);
    const ratio = zoomRatio(camera.zoom, view);
    const scale = Math.round(bubbleScale(ratio) * 100) / 100;
    room.em = font.current * scale;
    putVar(el, seen.current, "--bubble-scale", scale, "");
    putVar(el, seen.current, "--bubble-gap", Math.round(bubbleGap(camera.zoom) * 2) / 2, "px");
    const right = CAMERA_RIGHT.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = CAMERA_UP.copy(UP).applyQuaternion(camera.quaternion);
    for (const axis of BUBBLE_AXES) {
      const { run, rise } = bubbleSpacingInto(SPAN, camera.zoom, right, up, axis);
      room[axis].hold = bubbleLimit(SPAN, room.em);
      room[axis].grow = bubbleGrowLimit(SPAN, room.em);
      putVar(el, seen.current, axis === "x" ? "--bubble-run-x" : "--bubble-run-z", run, "px");
      putVar(el, seen.current, axis === "x" ? "--bubble-rise-x" : "--bubble-rise-z", rise, "px");
    }
  });
  return null;
}

/** An invisible floor over the ship: two quick clicks or taps on a room fly the camera in. */
function FloorPicker({ enabled, onRoom }: { enabled: boolean; onRoom: (room: RoomKey) => void }) {
  const last = useRef({ t: -Infinity, x: 0, z: 0 });
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (!enabled || e.delta > 4) return;
    const now = performance.now();
    const l = last.current;
    if (now - l.t < DOUBLE_TAP_MS && Math.hypot(e.point.x - l.x, e.point.z - l.z) < DOUBLE_TAP_M) {
      last.current = { t: -Infinity, x: 0, z: 0 };
      const room = roomAt([e.point.x, e.point.z]);
      if (room) onRoom(room);
    } else {
      last.current = { t: now, x: e.point.x, z: e.point.z };
    }
  };
  return (
    <mesh position={[CENTER.x, 0.02, CENTER.z]} rotation={[-Math.PI / 2, 0, 0]} visible={false} onClick={onClick}>
      <planeGeometry args={[SHIP_BOUNDS.maxX - SHIP_BOUNDS.minX, SHIP_BOUNDS.maxZ - SHIP_BOUNDS.minZ]} />
    </mesh>
  );
}

/**
 * Sets the frame rate. The canvas runs on demand: a timer asks for a frame every IDLE_FRAME_MS
 * (typing, idle sway and off-duty walks keep going), and while work moves someone, a reaction
 * plays, the camera moves or film mode is on, every display frame is drawn. The shadow map is
 * redrawn every frame for work and reactions and every second idle frame for off-duty motion.
 */
function Pacer({ pace, film, running, goals }: { pace: Pace; film: boolean; running: boolean; goals: CrewGoal[] }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);

  useEffect(() => {
    if (!running) return;
    invalidate();
    const timer = setInterval(() => invalidate(), IDLE_FRAME_MS);
    return () => clearInterval(timer);
  }, [running, invalidate]);

  // New goals: figures appear or leave. Redraw their shadows once; walkers pace themselves.
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [goals, gl, invalidate]);

  const lastShadow = useRef(-Infinity);
  useFrame(() => {
    const now = performance.now();
    const plan = renderPlan({
      hidden: false,
      offscreen: false,
      film,
      ...paceFlags(pace, now),
      sinceShadow: now - lastShadow.current,
    });
    if (plan.shadows) gl.shadowMap.needsUpdate = true;
    if (gl.shadowMap.needsUpdate) lastShadow.current = now;
    if (plan.fullRate) invalidate();
  });

  return null;
}

/** Soft studio reflections for the glossy toy plastic, built locally (no downloads). */
function Reflections({ night }: { night: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  useEffect(() => {
    scene.environmentIntensity = night ? 0.25 : 0.45;
  }, [scene, night]);
  return null;
}

function consoleStates(goals: CrewGoal[]): Record<string, ConsoleState> {
  const out: Record<string, ConsoleState> = {};
  for (const g of goals) {
    if (g.id !== g.station || !CONSOLES[g.station]) continue;
    out[g.station] = g.pose === "sit" ? (g.alert ? "alert" : "on") : g.pose === "hologram" ? "soon" : "off";
  }
  return out;
}

const BUBBLE_ROWS = bubbleRows(CONSOLES);
const NO_SLOT: BubbleSlot = { row: 0, axis: "x" };

/** Rooms where someone waits for the captain, each once. */
function alertRoomsOf(goals: CrewGoal[]): RoomKey[] {
  const rooms = new Set<RoomKey>();
  for (const g of goals) if (g.alert) rooms.add(g.room);
  return [...rooms].sort();
}

const NO_CHEERS: Record<string, number> = {};

function lookOf(goal: CrewGoal): number {
  const i = STATIONS.findIndex((s) => s.key === goal.id);
  if (i >= 0) return i;
  const n = Number(goal.id.replace(/\D/g, ""));
  return STATIONS.length + (Number.isFinite(n) ? n : 0);
}

function hasDesk(goal: CrewGoal): boolean {
  const c = CONSOLES[goal.station];
  return Boolean(c && c.pos[0] === goal.pos[0] && c.pos[1] === goal.pos[1]);
}

function World({
  goals,
  focusId,
  onSelect,
  filmMode,
  onContextLost,
  night = false,
  replicatorActive = false,
  shuttle = "parked",
  shuttleOffset,
  viewscreenText,
  cheers = NO_CHEERS,
  followId = null,
  onFollowEnd,
  jumpTo = null,
  resetNonce = 0,
}: WorldProps) {
  const positions = useMemo(() => new Map<string, THREE.Vector3>(), []);
  const pace = useMemo(createPace, []);
  const view = useMemo(createZoomView, []);
  const bubbleRoom = useMemo(createBubbleRoom, []);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [offscreen, setOffscreen] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const [lost, setLost] = useState(false);
  const lostCb = useRef(onContextLost);
  lostCb.current = onContextLost;

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Stop drawing while the ship is scrolled out of view (phones scroll past it to the panel).
  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) setOffscreen(!last.isIntersecting);
    });
    io.observe(el.closest(".world-frame") ?? el);
    return () => io.disconnect();
  }, []);

  const loop = renderPlan({ hidden, offscreen, film: filmMode, crewMoving: false, cameraMoving: false }).loop;

  useEffect(
    () => () => {
      document.body.style.cursor = "";
    },
    [],
  );

  const states = useMemo(() => consoleStates(goals), [goals]);
  const alertRooms = useMemo(() => alertRoomsOf(goals), [goals]);
  const sparks = useMemo(createBursts, []);
  const flyRef = useRef<((room: RoomKey) => void) | null>(null);
  const followEnd = useRef(onFollowEnd);
  followEnd.current = onFollowEnd;
  const flyToRoom = useCallback((room: RoomKey) => {
    followEnd.current?.();
    flyRef.current?.(room);
  }, []);
  const onControlsChange = useCallback(() => markCamera(pace, performance.now()), [pace]);
  const departures = useMemo<Departures>(() => ({ stamp: -Infinity, count: 0 }), []);
  // A crew member arriving at the replicator lights it for a moment, on top of the prop.
  const replicator = useMemo<ReplicatorSignal>(() => ({ until: -Infinity }), []);

  // The canvas loss listener: removed on unmount, and ignored once unmounting has begun,
  // because React Three Fiber forces a context loss itself after a normal unmount.
  const mounted = useRef(true);
  const lossListener = useRef<{ canvas: HTMLCanvasElement; handler: (e: Event) => void } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const l = lossListener.current;
      if (l) l.canvas.removeEventListener("webglcontextlost", l.handler);
      lossListener.current = null;
    };
  }, []);

  if (lost) throw new Error("WebGL context lost");

  return (
    <div
      ref={frameRef}
      className="bridge-world"
      role="img"
      aria-label="Starship deck showing the crew at work"
      style={{ position: "relative", width: "100%", height: "100%" }}
    >
      <Canvas
        orthographic
        shadows
        flat
        dpr={[1, 1.5]}
        frameloop={loop}
        camera={CAMERA}
        gl={GL}
        onCreated={({ gl, camera, scene, get }) => {
          camera.lookAt(CENTER);
          // Dev only: lets the browser console read draw calls (renderer.info), walk the scene and step frames.
          if (import.meta.env.DEV) (window as unknown as { __bridge?: object }).__bridge = { gl, scene, get };
          const handler = onContextLoss(
            () => mounted.current,
            () => {
              if (lostCb.current) lostCb.current();
              else setLost(true);
            },
          );
          lossListener.current?.canvas.removeEventListener("webglcontextlost", lossListener.current.handler);
          gl.domElement.addEventListener("webglcontextlost", handler);
          lossListener.current = { canvas: gl.domElement, handler };
        }}
      >
        <color attach="background" args={[SPACE]} />
        <Reflections night={night} />
        <hemisphereLight args={["#e6eeff", "#3b3558", night ? 0.6 : 1.1]} />
        <directionalLight
          position={SUN}
          intensity={night ? 1.15 : 2.1}
          color="#fff6e8"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
          shadow-camera-left={SHADOW_BOX.left}
          shadow-camera-right={SHADOW_BOX.right}
          shadow-camera-top={SHADOW_BOX.top}
          shadow-camera-bottom={SHADOW_BOX.bottom}
          shadow-camera-near={1}
          shadow-camera-far={70}
        />
        <Space night={night} />
        <Ship
          consoleStates={states}
          onSelect={onSelect}
          positions={positions}
          pace={pace}
          night={night}
          replicatorActive={replicatorActive}
          replicator={replicator}
          shuttle={shuttle}
          shuttleOffset={shuttleOffset}
          viewscreenText={viewscreenText}
          alertRooms={alertRooms}
          view={view}
        />
        <RoomSigns view={view} />
        {goals.map((g) => (
          <CrewMember
            key={g.id}
            goal={g}
            look={lookOf(g)}
            hasDesk={hasDesk(g)}
            focused={g.id === focusId}
            bubbleSlot={BUBBLE_ROWS[g.station] ?? NO_SLOT}
            bubbleRoom={bubbleRoom}
            positions={positions}
            departures={departures}
            pace={pace}
            replicator={replicator}
            cheer={g.id === g.station ? (cheers[g.station] ?? 0) : 0}
            sparks={sparks}
            onSelect={onSelect}
          />
        ))}
        <Sparkles bursts={sparks} pace={pace} />
        <FloorPicker enabled={!filmMode} onRoom={flyToRoom} />
        <OrbitControls
          makeDefault
          target={START_TARGET}
          enablePan={!filmMode}
          screenSpacePanning={false}
          zoomToCursor={!filmMode}
          mouseButtons={MOUSE_BUTTONS}
          touches={TOUCHES}
          enableDamping
          dampingFactor={0.15}
          minPolarAngle={0.35}
          // Keep under 70 degrees (OrbitControls' TILT_LIMIT): beyond it, zoom to the pointer stops moving the target.
          maxPolarAngle={1.2}
          rotateSpeed={0.6}
          zoomSpeed={1.6}
          onChange={onControlsChange}
        />
        <CameraRig
          focusId={focusId}
          positions={positions}
          filmMode={filmMode}
          followId={followId}
          onFollowEnd={onFollowEnd}
          jumpTo={jumpTo}
          resetNonce={resetNonce}
          keys={!filmMode && loop !== "never"}
          flyRef={flyRef}
          pace={pace}
          view={view}
        />
        <BubbleSizing host={frameRef} view={view} room={bubbleRoom} />
        <Pacer pace={pace} film={filmMode} running={loop !== "never"} goals={goals} />
      </Canvas>
    </div>
  );
}

// A poll that changes nothing keeps the same props, so the scene is not re-rendered.
export default memo(World);
