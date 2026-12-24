import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  AZIMUTH,
  ELEVATION,
  FIT_BOX,
  FIT_CENTER,
  azimuthFor,
  clampTarget,
  fitMarginFor,
  panStep,
  roomFrame,
  shouldPanFromKey,
  keyPan,
  dragKind,
  inputCancels,
  restoreRadius,
} from "@/bridge/world/camera";
import { fitZoom, project } from "@/bridge/world/fit";
import { SHIP_BOUNDS } from "@/bridge/world/dimensions";
import { ROOMS, roomAt } from "@/bridge/world/layout";

describe("clampTarget", () => {
  it("leaves a target over the ship alone", () => {
    expect(clampTarget(0, 0)).toEqual([0, 0]);
    expect(clampTarget(SHIP_BOUNDS.maxX, SHIP_BOUNDS.minZ)).toEqual([SHIP_BOUNDS.maxX, SHIP_BOUNDS.minZ]);
  });

  it("keeps the target within the ship bounds plus one metre", () => {
    expect(clampTarget(1000, -1000)).toEqual([SHIP_BOUNDS.maxX + 1, SHIP_BOUNDS.minZ - 1]);
    expect(clampTarget(-1000, 1000)).toEqual([SHIP_BOUNDS.minX - 1, SHIP_BOUNDS.maxZ + 1]);
    expect(clampTarget(SHIP_BOUNDS.maxX + 0.5, 0)).toEqual([SHIP_BOUNDS.maxX + 0.5, 0]);
  });
});

describe("panStep", () => {
  it("moves right and up the screen for a camera looking north", () => {
    const [rx, rz] = panStep(0, 1, 0);
    expect(rx).toBeCloseTo(1);
    expect(rz).toBeCloseTo(0);
    const [fx, fz] = panStep(0, 0, 1);
    expect(fx).toBeCloseTo(0);
    expect(fz).toBeCloseTo(-1);
  });

  it("follows the camera azimuth: right on screen stays right on screen", () => {
    for (const a of [AZIMUTH, -1.15, 0.9, 2.5, -3]) {
      const [x, z] = panStep(a, 1, 0);
      const s = project([x, 0, z], [0, 0, 0], a, ELEVATION);
      expect(s.right).toBeCloseTo(1, 6);
      expect(s.up).toBeCloseTo(0, 6);
      const [ux, uz] = panStep(a, 0, 1);
      const t = project([ux, 0, uz], [0, 0, 0], a, ELEVATION);
      expect(t.right).toBeCloseTo(0, 6);
      expect(t.up).toBeGreaterThan(0);
    }
  });

  it("keeps diagonal steps the same length as straight ones", () => {
    const [x, z] = panStep(0.7, 1, 1);
    expect(Math.hypot(x, z)).toBeCloseTo(1, 6);
  });
});

describe("fitMarginFor", () => {
  it("leaves less free frame on tall screens, where the long ship is held by the width", () => {
    expect(fitMarginFor(390 / 500)).toBeLessThan(fitMarginFor(16 / 9));
    expect(fitMarginFor(16 / 9)).toBe(0.08);
    expect(fitMarginFor(0.5)).toBeGreaterThan(0);
  });

  it("still keeps every corner of the ship inside a phone frame", () => {
    const [w, h] = [346, 441];
    const aspect = w / h;
    const zoom = fitZoom(w, h, FIT_BOX, FIT_CENTER, [azimuthFor(aspect)], ELEVATION, fitMarginFor(aspect));
    for (const x of [FIT_BOX.minX, FIT_BOX.maxX])
      for (const y of [FIT_BOX.minY, FIT_BOX.maxY])
        for (const z of [FIT_BOX.minZ, FIT_BOX.maxZ]) {
          const s = project([x, y, z], FIT_CENTER, azimuthFor(aspect), ELEVATION);
          expect(Math.abs(s.right) * zoom).toBeLessThan(w / 2);
          expect(Math.abs(s.up) * zoom).toBeLessThan(h / 2);
        }
  });
});

describe("roomFrame", () => {
  it("puts the target inside each room, on the floor", () => {
    for (const room of ROOMS) {
      const f = roomFrame(room.key, 16 / 9);
      expect(roomAt([f.target[0], f.target[2]])).toBe(room.key);
      expect(f.target[1]).toBeGreaterThanOrEqual(0);
      expect(f.target[1]).toBeLessThan(1);
    }
  });

  it("zooms in so the room fills about 70% of the view", () => {
    for (const [w, h] of [
      [1600, 900],
      [390, 500],
    ]) {
      const aspect = w / h;
      const azimuth = azimuthFor(aspect);
      const fit = fitZoom(w, h, FIT_BOX, FIT_CENTER, [azimuth], ELEVATION, fitMarginFor(aspect));
      for (const room of ROOMS) {
        const f = roomFrame(room.key, aspect);
        expect(f.zoom).toBeGreaterThan(1);
        const zoom = fit * f.zoom;
        let r = 0;
        let u = 0;
        for (const x of [room.x, room.x + room.w])
          for (const y of [0, 2.2])
            for (const z of [room.z, room.z + room.d]) {
              const s = project([x, y, z], f.target, azimuth, ELEVATION);
              r = Math.max(r, Math.abs(s.right));
              u = Math.max(u, Math.abs(s.up));
            }
        const fill = Math.max((2 * r * zoom) / w, (2 * u * zoom) / h);
        expect(fill).toBeGreaterThan(0.6);
        expect(fill).toBeLessThan(0.8);
      }
    }
  });
});

describe("keyboard pan", () => {
  const key = (k: string, over: Partial<KeyboardEvent> = {}) =>
    ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...over }) as KeyboardEvent;

  it("pans on arrow keys and WASD", () => {
    for (const k of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "A", "s", "d"]) {
      expect(shouldPanFromKey(key(k), document.body)).toBe(true);
    }
    expect(shouldPanFromKey(key("q"), document.body)).toBe(false);
    expect(shouldPanFromKey(key("Enter"), null)).toBe(false);
  });

  it("leaves shortcuts with Ctrl, Cmd or Alt alone", () => {
    expect(shouldPanFromKey(key("s", { ctrlKey: true }), document.body)).toBe(false);
    expect(shouldPanFromKey(key("a", { metaKey: true }), document.body)).toBe(false);
    expect(shouldPanFromKey(key("ArrowLeft", { altKey: true }), document.body)).toBe(false);
  });

  it("ignores keys while typing or inside a dialog", () => {
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inDialog = document.createElement("button");
    dialog.appendChild(inDialog);
    document.body.append(input, area, select, editable, dialog);
    for (const el of [input, area, select, editable, dialog, inDialog]) {
      expect(shouldPanFromKey(key("ArrowUp"), el)).toBe(false);
      expect(shouldPanFromKey(key("ArrowUp"), el, true)).toBe(false);
    }
    document.body.innerHTML = "";
  });

  it("pans only when the focus is on the page, the ship or the room buttons", () => {
    const frame = document.createElement("section");
    frame.className = "world-frame";
    const inFrame = document.createElement("button");
    frame.appendChild(inFrame);
    const jumps = document.createElement("div");
    jumps.className = "room-jumps";
    const jump = document.createElement("button");
    jumps.appendChild(jump);
    const crewRow = document.createElement("button");
    document.body.append(frame, jumps, crewRow);
    expect(shouldPanFromKey(key("ArrowUp"), null)).toBe(true);
    expect(shouldPanFromKey(key("ArrowUp"), document.body)).toBe(true);
    expect(shouldPanFromKey(key("ArrowUp"), document.documentElement)).toBe(true);
    expect(shouldPanFromKey(key("ArrowUp"), frame)).toBe(true);
    expect(shouldPanFromKey(key("ArrowUp"), inFrame)).toBe(true);
    expect(shouldPanFromKey(key("ArrowUp"), jump)).toBe(true);
    // A crew list button keeps its arrows for scrolling, unless the pointer rests over the ship.
    expect(shouldPanFromKey(key("ArrowDown"), crewRow)).toBe(false);
    expect(shouldPanFromKey(key("ArrowDown"), crewRow, true)).toBe(true);
    document.body.innerHTML = "";
  });

  it("turns held keys into a screen direction", () => {
    expect(keyPan(new Set())).toEqual([0, 0]);
    expect(keyPan(new Set(["d"]))).toEqual([1, 0]);
    expect(keyPan(new Set(["arrowleft"]))).toEqual([-1, 0]);
    expect(keyPan(new Set(["w", "arrowup"]))).toEqual([0, 1]);
    expect(keyPan(new Set(["s", "a"]))).toEqual([-1, -1]);
    expect(keyPan(new Set(["a", "d"]))).toEqual([0, 0]);
  });
});

describe("dragKind", () => {
  const mouse = { pointerType: "mouse", pointers: 1, button: 0, modified: false };

  it("ignores presses that barely move", () => {
    expect(dragKind({ ...mouse, dx: 3, dy: 3 })).toBe("none");
    expect(dragKind({ ...mouse, button: 2, dx: 0, dy: 4 })).toBe("none");
  });

  it("tells a rotate from a move with the mouse, as OrbitControls maps the buttons", () => {
    expect(dragKind({ ...mouse, dx: 20, dy: 0 })).toBe("rotate");
    expect(dragKind({ ...mouse, modified: true, dx: 20, dy: 0 })).toBe("move");
    expect(dragKind({ ...mouse, button: 2, dx: 20, dy: 0 })).toBe("move");
    expect(dragKind({ ...mouse, button: 2, modified: true, dx: 20, dy: 0 })).toBe("rotate");
    expect(dragKind({ ...mouse, button: 1, dx: 0, dy: 20 })).toBe("move");
  });

  it("leaves a vertical one-finger swipe to the page and rotates on a sideways one", () => {
    const touch = { pointerType: "touch", pointers: 1, button: 0, modified: false };
    expect(dragKind({ ...touch, dx: 2, dy: 30 })).toBe("none");
    expect(dragKind({ ...touch, dx: 30, dy: 5 })).toBe("rotate");
    expect(dragKind({ ...touch, pointers: 2, dx: 2, dy: 30 })).toBe("move");
  });
});

describe("inputCancels", () => {
  it("a rotation keeps glides and zoom goals, and stops following and a reset turn", () => {
    expect(inputCancels("rotate")).toEqual({ follow: true, turn: true, glide: false, zoom: false });
  });

  it("a pan, zoom, pinch or key pan stops everything the camera was doing on its own", () => {
    expect(inputCancels("move")).toEqual({ follow: true, turn: true, glide: true, zoom: true });
  });
});

describe("restoreRadius", () => {
  it("puts the camera back at the distance along the same line", () => {
    const pos = { x: 3, y: 4, z: 0 };
    expect(restoreRadius(pos, { x: 0, y: 0, z: 0 }, 10)).toBe(true);
    expect(pos.x).toBeCloseTo(6);
    expect(pos.y).toBeCloseTo(8);
    expect(pos.z).toBeCloseTo(0);
  });

  it("leaves a camera already at the distance, or on the target, alone", () => {
    const at = { x: 1, y: 10, z: 1 };
    expect(restoreRadius(at, { x: 1, y: 0, z: 1 }, 10)).toBe(false);
    expect(at).toEqual({ x: 1, y: 10, z: 1 });
    const on = { x: 2, y: 2, z: 2 };
    expect(restoreRadius(on, { x: 2, y: 2, z: 2 }, 10)).toBe(false);
  });

  it("keeps the distance through repeated zooms to the pointer near the edges", () => {
    const DISTANCE = 80;
    const el = document.createElement("div");
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
    const cam = new THREE.OrthographicCamera(-500, 500, 300, -300, 0.1, 400);
    cam.zoom = 20;
    cam.updateProjectionMatrix();
    cam.position.set(
      Math.sin(AZIMUTH) * Math.cos(ELEVATION) * DISTANCE,
      0.3 + Math.sin(ELEVATION) * DISTANCE,
      Math.cos(AZIMUTH) * Math.cos(ELEVATION) * DISTANCE,
    );
    const controls = new OrbitControls(cam, el);
    controls.target.set(0, 0.3, 0);
    Object.assign(controls, { zoomToCursor: true, screenSpacePanning: false, minZoom: 12, maxZoom: 100, minPolarAngle: 0.35, maxPolarAngle: 1.2 });
    // The same listener as the world's camera rig.
    controls.addEventListener("change", () => {
      const t = controls.target;
      const [x, z] = clampTarget(t.x, t.z);
      cam.position.x += x - t.x;
      cam.position.z += z - t.z;
      t.x = x;
      t.z = z;
      restoreRadius(cam.position, t, DISTANCE);
    });
    controls.update();
    const wheel = (clientY: number, deltaY: number) =>
      el.dispatchEvent(new WheelEvent("wheel", { clientX: 500, clientY, deltaY, cancelable: true }));
    for (let cycle = 0; cycle < 4; cycle++) {
      for (let i = 0; i < 6; i++) wheel(20, -100);
      for (let i = 0; i < 6; i++) wheel(580, 100);
      expect(cam.position.distanceTo(controls.target)).toBeCloseTo(DISTANCE, 2);
    }
    // The target really moved, so the zoom went to the pointer.
    expect(controls.target.length()).toBeGreaterThan(1);
    controls.dispose();
  });
});
