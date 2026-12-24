import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FOCUS_ZOOM, FULL_TURN, fitZoom, project, zoomLimits, type Box } from "@/bridge/world/fit";

const BOX: Box = { minX: -16, maxX: 15, minY: -0.7, maxY: 2.2, minZ: -9.6, maxZ: 9.6 };
const CENTER = [-0.5, 0.3, 0] as const;
const corners = (b: Box) =>
  [b.minX, b.maxX].flatMap((x) =>
    [b.minY, b.maxY].flatMap((y) => [b.minZ, b.maxZ].map((z) => [x, y, z] as const)),
  );

describe("camera fit", () => {
  it("matches three's lookAt camera axes", () => {
    const a = -1.15;
    const e = 0.62;
    const cam = new THREE.OrthographicCamera();
    cam.position
      .set(...CENTER)
      .add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(80));
    cam.lookAt(...CENTER);
    cam.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const p = new THREE.Vector3(7, 1.5, -4);
    const rel = p.clone().sub(new THREE.Vector3(...CENTER));
    const s = project([7, 1.5, -4], CENTER, a, e);
    expect(s.right).toBeCloseTo(rel.dot(right), 6);
    expect(s.up).toBeCloseTo(rel.dot(up), 6);
  });

  it("keeps every corner of the ship inside a phone frame with a margin", () => {
    const w = 346;
    const h = 441;
    const zoom = fitZoom(w, h, BOX, CENTER, [-1.15], 0.62);
    for (const c of corners(BOX)) {
      const s = project(c, CENTER, -1.15, 0.62);
      expect(Math.abs(s.right * zoom)).toBeLessThanOrEqual((w / 2) * 0.921);
      expect(Math.abs(s.up * zoom)).toBeLessThanOrEqual((h / 2) * 0.921);
    }
  });

  it("zooms out a little more for a full orbit than for one angle", () => {
    const one = fitZoom(1100, 700, BOX, CENTER, [-0.55], 0.62);
    const all = fitZoom(1100, 700, BOX, CENTER, FULL_TURN, 0.62);
    expect(all).toBeLessThanOrEqual(one);
    for (const a of FULL_TURN) {
      for (const c of corners(BOX)) {
        expect(Math.abs(project(c, CENTER, a, 0.62).right * all)).toBeLessThanOrEqual(550);
      }
    }
  });

  it("scales with the canvas and survives an empty canvas", () => {
    const small = fitZoom(400, 4000, BOX, CENTER, [-0.55], 0.62);
    const big = fitZoom(800, 4000, BOX, CENTER, [-0.55], 0.62);
    expect(big).toBeCloseTo(small * 2, 6);
    expect(fitZoom(0, 0, BOX, CENTER, [-0.55], 0.62)).toBe(1);
  });
});

describe("zoomLimits", () => {
  it("lets the viewer zoom in to five times the fitted zoom and out to 0.6 of it", () => {
    expect(zoomLimits(40)).toEqual({ min: 24, max: 200 });
  });

  it("keeps the focus zoom and the fitted zoom inside the range", () => {
    const { min, max } = zoomLimits(10);
    expect(min).toBeLessThan(10);
    expect(max).toBeGreaterThanOrEqual(10 * FOCUS_ZOOM);
  });
});
