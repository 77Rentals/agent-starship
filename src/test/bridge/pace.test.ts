import { describe, expect, it } from "vitest";
import {
  HOLD_MS,
  IDLE_FRAME_MS,
  createPace,
  markCamera,
  markCrew,
  markFigure,
  markIdle,
  onDutyMove,
  paceFlags,
  renderPlan,
  type RenderFlags,
} from "@/bridge/world/pace";

const quiet: RenderFlags = { hidden: false, offscreen: false, film: false, crewMoving: false, cameraMoving: false };

describe("renderPlan", () => {
  it("stops drawing while the tab is hidden or the ship is scrolled away", () => {
    for (const over of [{ hidden: true }, { offscreen: true }, { offscreen: true, film: true, crewMoving: true }]) {
      expect(renderPlan({ ...quiet, ...over })).toEqual({ loop: "never", fullRate: false, shadows: false });
    }
  });

  it("drops to the idle rate with frozen shadows when nothing moves", () => {
    expect(renderPlan(quiet)).toEqual({ loop: "demand", fullRate: false, shadows: false });
  });

  it("draws every frame and redraws shadows while the crew moves", () => {
    expect(renderPlan({ ...quiet, crewMoving: true })).toEqual({ loop: "demand", fullRate: true, shadows: true });
  });

  it("draws every frame without redrawing shadows for camera moves and film mode", () => {
    expect(renderPlan({ ...quiet, cameraMoving: true })).toEqual({ loop: "demand", fullRate: true, shadows: false });
    expect(renderPlan({ ...quiet, film: true })).toEqual({ loop: "demand", fullRate: true, shadows: false });
  });

  it("keeps off-duty motion at the idle rate, redrawing shadows every second idle frame", () => {
    let last = -Infinity;
    let shadows = 0;
    const frames = 30;
    for (let i = 0; i < frames; i++) {
      const now = i * IDLE_FRAME_MS + (i % 3) - 1;
      const plan = renderPlan({ ...quiet, idleMoving: true, sinceShadow: now - last });
      expect(plan.fullRate).toBe(false);
      if (plan.shadows) {
        shadows++;
        last = now;
      }
    }
    expect(shadows).toBe(frames / 2);
  });

  it("never redraws shadows for off-duty motion more often than every second frame at full rate", () => {
    expect(renderPlan({ ...quiet, idleMoving: true, cameraMoving: true, sinceShadow: 17 }).shadows).toBe(false);
    expect(renderPlan({ ...quiet, idleMoving: true, cameraMoving: true, sinceShadow: 50 }).shadows).toBe(true);
    expect(renderPlan({ ...quiet, idleMoving: true, crewMoving: true, sinceShadow: 0 }).shadows).toBe(true);
  });

  it("does not redraw shadows when nothing moves, however long ago the last redraw was", () => {
    expect(renderPlan({ ...quiet, idleMoving: false, sinceShadow: 1e9 }).shadows).toBe(false);
  });
});

describe("onDutyMove", () => {
  it("is on duty when called to a console or leaving one", () => {
    expect(onDutyMove("sit", "sofa")).toBe(true);
    expect(onDutyMove("sofa", "sit")).toBe(true);
    expect(onDutyMove("sit", "sit")).toBe(true);
  });

  it("is off duty between off-duty activities", () => {
    for (const [goal, rest] of [
      ["sofa", "chess"],
      ["replicator", "window"],
      ["nap", "lounge"],
      ["chat", "stretch"],
      ["hologram", "hologram"],
    ]) {
      expect(onDutyMove(goal, rest)).toBe(false);
    }
  });

  it("marks full rate for duty and the idle rate otherwise", () => {
    const duty = createPace();
    markFigure(duty, 1000, true);
    expect(paceFlags(duty, 1000)).toEqual({ crewMoving: true, cameraMoving: false, idleMoving: false });
    const off = createPace();
    markFigure(off, 1000, false);
    expect(paceFlags(off, 1000)).toEqual({ crewMoving: false, cameraMoving: false, idleMoving: true });
    expect(renderPlan({ ...quiet, ...paceFlags(off, 1000) }).fullRate).toBe(false);
  });
});

describe("pace", () => {
  it("starts quiet", () => {
    expect(paceFlags(createPace(), 0)).toEqual({ crewMoving: false, cameraMoving: false, idleMoving: false });
  });

  it("holds a mark for HOLD_MS, separately for crew, camera and idle motion", () => {
    const pace = createPace();
    markCrew(pace, 1000);
    expect(paceFlags(pace, 1000 + HOLD_MS - 1)).toEqual({ crewMoving: true, cameraMoving: false, idleMoving: false });
    expect(paceFlags(pace, 1000 + HOLD_MS)).toEqual({ crewMoving: false, cameraMoving: false, idleMoving: false });
    markCamera(pace, 2000);
    expect(paceFlags(pace, 2000)).toEqual({ crewMoving: false, cameraMoving: true, idleMoving: false });
    markIdle(pace, 3000);
    expect(paceFlags(pace, 3000 + HOLD_MS - 1)).toEqual({ crewMoving: false, cameraMoving: false, idleMoving: true });
    expect(paceFlags(pace, 3000 + HOLD_MS).idleMoving).toBe(false);
  });

  it("never shortens a hold with an older mark", () => {
    const pace = createPace();
    markCrew(pace, 5000);
    markCrew(pace, 4000);
    expect(paceFlags(pace, 5000 + HOLD_MS - 1).crewMoving).toBe(true);
  });
});
