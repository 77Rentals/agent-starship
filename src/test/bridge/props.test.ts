import { describe, expect, it } from "vitest";
import {
  FLYBY_PERIOD,
  chairYaw,
  collectSpots,
  doorOpen,
  flyby,
  isNight,
  loopLength,
  nearAny,
  pointOnLoop,
  SHUTTLE_FLIGHT_S,
  SHUTTLE_LIFT,
  shuttlePose,
  shuttleProgress,
} from "@/bridge/world/props/logic";
import { HOLD_MS, createPace, markProps, paceFlags } from "@/bridge/world/pace";
import { ROBOT_LOOP, type Vec } from "@/bridge/world/layout";

/** Unix seconds for a wall-clock time ship time (UTC-5 all year). */
const shipAt = (h: number, m = 0) => Date.UTC(2026, 9, 31, h + 5, m) / 1000;
const at = (x: number, z: number) => ({ x, z });

describe("isNight", () => {
  it("is night from 19:00 to 06:00 on the ship clock", () => {
    expect(isNight(shipAt(18, 59))).toBe(false);
    expect(isNight(shipAt(19, 0))).toBe(true);
    expect(isNight(shipAt(23, 30))).toBe(true);
    expect(isNight(shipAt(0, 0))).toBe(true);
    expect(isNight(shipAt(5, 59))).toBe(true);
    expect(isNight(shipAt(6, 0))).toBe(false);
    expect(isNight(shipAt(12, 0))).toBe(false);
  });
});

describe("doorOpen", () => {
  const door: Vec = [4.8, 1];

  it("opens for anyone within 1.6 m of the door and stays shut otherwise", () => {
    expect(doorOpen(door, [at(4.8, 2.5)], "x")).toBe(true);
    expect(doorOpen(door, [at(4.8, 2.7)], "x")).toBe(false);
    expect(doorOpen(door, [at(20, 0), at(4.8 + 1.5, 1)], "x")).toBe(true);
  });

  it("is shut on an empty ship", () => {
    expect(doorOpen(door, [], "x")).toBe(false);
  });

  it("measures from the whole opening along the wall axis", () => {
    // 1.6 m along the wall and 1.2 m out: 2 m from the door point, but the opening runs
    // 1 m along x either side of it, so the edge of the opening is 1.34 m away.
    expect(doorOpen(door, [at(6.4, 2.2)], "x", 1)).toBe(true);
    expect(doorOpen(door, [at(6.4, 2.2)], "x")).toBe(false);
    // Across a wall that runs along z the same point is 1.61 m from the opening.
    expect(doorOpen(door, [at(6.4, 2.2)], "z", 1)).toBe(false);
    expect(doorOpen(door, [at(6.0, 2.0)], "z", 1)).toBe(true);
  });
});

describe("nearAny", () => {
  it("finds a position within the radius", () => {
    expect(nearAny(0, 0, [at(0.9, 0)], 1)).toBe(true);
    expect(nearAny(0, 0, [at(1.1, 0)], 1)).toBe(false);
  });
});

describe("collectSpots", () => {
  it("copies the map's positions into the same array every time", () => {
    const out = [at(9, 9), at(8, 8), at(7, 7)];
    const a = at(0, 0.5);
    const b = at(3, 1);
    const map = new Map([
      ["a", a],
      ["b", b],
    ]);
    expect(collectSpots(map, out)).toBe(out);
    expect(out).toEqual([a, b]);
    expect(nearAny(0, 0, collectSpots(map, out), 1)).toBe(true);
    map.delete("a");
    expect(collectSpots(map, out)).toEqual([b]);
  });
});

describe("pointOnLoop", () => {
  const square: Vec[] = [
    [0, 0],
    [2, 0],
    [2, 1],
    [0, 1],
  ];

  it("measures the closed loop", () => {
    expect(loopLength(square)).toBeCloseTo(6);
    const robot = ROBOT_LOOP.reduce((sum, p, i) => {
      const q = ROBOT_LOOP[(i + 1) % ROBOT_LOOP.length];
      return sum + Math.hypot(q[0] - p[0], q[1] - p[1]);
    }, 0);
    expect(loopLength(ROBOT_LOOP)).toBeCloseTo(robot);
  });

  it("walks the loop by distance, heading along each leg, and wraps", () => {
    const out = { x: 0, z: 0, heading: 0 };
    pointOnLoop(square, 1, out);
    expect(out.x).toBeCloseTo(1);
    expect(out.z).toBeCloseTo(0);
    expect(out.heading).toBeCloseTo(Math.PI / 2);
    pointOnLoop(square, 2.5, out);
    expect(out.x).toBeCloseTo(2);
    expect(out.z).toBeCloseTo(0.5);
    expect(out.heading).toBeCloseTo(0);
    pointOnLoop(square, 5.5, out);
    expect(out.x).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(0.5);
    pointOnLoop(square, 7, out);
    expect(out.x).toBeCloseTo(1);
    expect(out.z).toBeCloseTo(0);
    pointOnLoop(square, -1, out);
    expect(out.x).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(1);
  });
});

describe("chairYaw", () => {
  const pos: Vec = [0, 0];
  const facing = Math.PI;
  const rest = facing + 0.6;

  it("rests at its own angle with nobody around", () => {
    expect(chairYaw(pos, facing, rest, [])).toBe(rest);
    expect(chairYaw(pos, facing, rest, [at(5, 5)])).toBe(rest);
  });

  it("turns toward someone walking up to it", () => {
    expect(chairYaw(pos, facing, rest, [at(1, 0)])).toBeCloseTo(Math.PI / 2);
    expect(chairYaw(pos, facing, rest, [at(0, -1.2)])).toBeCloseTo(Math.PI);
  });

  it("faces the console once someone sits in it", () => {
    expect(chairYaw(pos, facing, rest, [at(0.1, 0.1), at(1, 0)])).toBe(facing);
  });
});

describe("flyby", () => {
  it("is the same for the same moment and changes over time", () => {
    const t = 1_800_000_000;
    expect(flyby(t)).toEqual(flyby(t));
    const seen = new Set<string>();
    for (let s = 0; s < 6 * 3600; s += 10) {
      const f = flyby(t + s);
      if (f) seen.add(f.kind);
    }
    expect(seen).toEqual(new Set(["planet", "nebula"]));
  });

  it("passes once every few minutes, drifting from one side to the other", () => {
    const start = Math.ceil(1_800_000_000 / FLYBY_PERIOD) * FLYBY_PERIOD;
    expect(FLYBY_PERIOD).toBeGreaterThanOrEqual(120);
    expect(FLYBY_PERIOD).toBeLessThanOrEqual(600);
    let visible = 0;
    let last = -1;
    for (let s = 0; s < FLYBY_PERIOD; s += 1) {
      const f = flyby(start + s);
      if (!f) continue;
      visible++;
      expect(f.progress).toBeGreaterThanOrEqual(0);
      expect(f.progress).toBeLessThanOrEqual(1);
      expect(f.progress).toBeGreaterThan(last);
      last = f.progress;
    }
    expect(visible).toBeGreaterThan(30);
    expect(visible).toBeLessThan(FLYBY_PERIOD);
  });
});

describe("markProps", () => {
  it("asks for full rate without redrawing shadows", () => {
    const pace = createPace();
    markProps(pace, 1000);
    expect(paceFlags(pace, 1000 + HOLD_MS - 1)).toEqual({ crewMoving: false, cameraMoving: true, idleMoving: false });
    expect(paceFlags(pace, 1000 + HOLD_MS)).toEqual({ crewMoving: false, cameraMoving: false, idleMoving: false });
  });
});

describe("shuttle flight", () => {
  const run = (from: number, away: boolean, seconds: number, fps = 60) => {
    let p = from;
    for (let i = 0; i < Math.round(seconds * fps); i++) p = shuttleProgress(p, away, 1 / fps);
    return p;
  };

  it("sits in the bay at progress 0 and is gone from view at progress 1", () => {
    expect(shuttlePose(0)).toEqual({ y: 0, forward: 0, tilt: 0, scale: 1 });
    const gone = shuttlePose(1);
    expect(gone.scale).toBe(0);
    expect(gone.forward).toBeGreaterThan(20);
  });

  it("lifts about 1.5 m with a small tilt before it slides forward", () => {
    const t = (s: number) => s / SHUTTLE_FLIGHT_S;
    const lifted = shuttlePose(t(1.2));
    expect(lifted.forward).toBe(0);
    expect(lifted.y).toBeGreaterThan(1.3);
    expect(SHUTTLE_LIFT).toBeGreaterThanOrEqual(1.4);
    expect(SHUTTLE_LIFT).toBeLessThanOrEqual(1.7);
    expect(lifted.tilt).toBeGreaterThan(0);
    expect(lifted.tilt).toBeLessThan(0.25);
    expect(shuttlePose(t(1.5)).y).toBeCloseTo(SHUTTLE_LIFT, 5);
  });

  it("only rises, moves away and shrinks as it leaves", () => {
    let prev = shuttlePose(0);
    for (let p = 0.01; p <= 1.0001; p += 0.01) {
      const now = shuttlePose(Math.min(1, p));
      expect(now.y).toBeGreaterThanOrEqual(prev.y);
      expect(now.forward).toBeGreaterThanOrEqual(prev.forward);
      expect(now.scale).toBeLessThanOrEqual(prev.scale);
      prev = now;
    }
  });

  it("takes about four seconds to leave and four to land", () => {
    expect(SHUTTLE_FLIGHT_S).toBe(4);
    expect(run(0, true, 2)).toBeCloseTo(0.5, 2);
    expect(run(0, true, 4.05)).toBe(1);
    expect(run(1, false, 2)).toBeCloseTo(0.5, 2);
    expect(run(1, false, 4.05)).toBe(0);
  });

  it("stays put once it is where it should be", () => {
    expect(shuttleProgress(0, false, 0.5)).toBe(0);
    expect(shuttleProgress(1, true, 0.5)).toBe(1);
  });

  it("turns round mid-flight from where it is instead of jumping", () => {
    const half = run(0, true, 1);
    expect(half).toBeCloseTo(0.25, 2);
    expect(shuttleProgress(half, false, 1 / 60)).toBeLessThan(half);
    expect(run(half, false, 1.05)).toBe(0);
  });

  it("ignores a long frame gap beyond the end of the flight", () => {
    expect(shuttleProgress(0, true, 30)).toBe(1);
    expect(shuttleProgress(1, false, 30)).toBe(0);
  });
});
