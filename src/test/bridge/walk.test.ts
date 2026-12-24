import { describe, it, expect } from "vitest";
import type { Vec } from "@/bridge/world/layout";
import { departureDelay, headingOf, stepAlong, turnTo } from "@/bridge/world/walk";

const close = (a: Vec, b: Vec) => {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
};

describe("stepAlong", () => {
  // From the start (0,0) go 4 m toward +x, then 3 m toward +z.
  const path: Vec[] = [
    [0, 0],
    [4, 0],
    [4, 3],
  ];

  it("moves along the first segment when the step is short", () => {
    const r = stepAlong(path.slice(1), [0, 0], 1.5);
    close(r.pos, [1.5, 0]);
    expect(r.path).toEqual([
      [4, 0],
      [4, 3],
    ]);
    expect(r.heading).toBeCloseTo(Math.PI / 2, 6);
  });

  it("crosses a corner and lands on the second segment", () => {
    const r = stepAlong(path.slice(1), [0, 0], 5);
    close(r.pos, [4, 1]);
    expect(r.path).toEqual([[4, 3]]);
    expect(r.heading).toBeCloseTo(0, 6);
  });

  it("stops at the last point with an empty path on overshoot", () => {
    const r = stepAlong(path.slice(1), [0, 0], 50);
    close(r.pos, [4, 3]);
    expect(r.path).toEqual([]);
    expect(r.heading).toBeCloseTo(0, 6);
  });

  it("skips points the walker already stands on", () => {
    const r = stepAlong(
      [
        [0, 0],
        [0, -2],
      ],
      [0, 0],
      1,
    );
    close(r.pos, [0, -1]);
    expect(r.heading).toBeCloseTo(Math.PI, 6);
  });

  it("keeps the position when the path is empty", () => {
    const r = stepAlong([], [2, 2], 1);
    close(r.pos, [2, 2]);
    expect(r.path).toEqual([]);
    expect(Number.isNaN(r.heading)).toBe(true);
  });

  it("does not mutate the input path", () => {
    const input: Vec[] = [
      [4, 0],
      [4, 3],
    ];
    stepAlong(input, [0, 0], 5);
    expect(input).toEqual([
      [4, 0],
      [4, 3],
    ]);
  });
});

describe("headingOf", () => {
  it("uses the layout yaw convention: 0 toward +z, PI/2 toward +x", () => {
    expect(headingOf([0, 0], [0, 1])).toBeCloseTo(0, 6);
    expect(headingOf([0, 0], [1, 0])).toBeCloseTo(Math.PI / 2, 6);
    expect(Math.abs(headingOf([0, 0], [0, -1]))).toBeCloseTo(Math.PI, 6);
    expect(headingOf([0, 0], [-1, 0])).toBeCloseTo(-Math.PI / 2, 6);
  });
});

describe("turnTo", () => {
  it("takes the short way round", () => {
    expect(turnTo(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2, 6);
    expect(turnTo(Math.PI * 0.9, -Math.PI * 0.9)).toBeCloseTo(Math.PI * 0.2, 6);
    expect(turnTo(-Math.PI * 0.9, Math.PI * 0.9)).toBeCloseTo(-Math.PI * 0.2, 6);
    expect(turnTo(0, Math.PI * 4)).toBeCloseTo(0, 6);
  });
});

describe("departureDelay", () => {
  it("lets the first walker go at once and files the rest out 0.35 s apart", () => {
    const dep = { stamp: -Infinity, count: 0 };
    expect(departureDelay(dep, 1000)).toBe(0);
    expect(departureDelay(dep, 1001)).toBeCloseTo(0.35, 6);
    expect(departureDelay(dep, 1010)).toBeCloseTo(0.7, 6);
  });

  it("starts a new group once the last group is a moment old", () => {
    const dep = { stamp: -Infinity, count: 0 };
    departureDelay(dep, 1000);
    departureDelay(dep, 1001);
    expect(departureDelay(dep, 2000)).toBe(0);
    expect(departureDelay(dep, 2002)).toBeCloseTo(0.35, 6);
  });
});
