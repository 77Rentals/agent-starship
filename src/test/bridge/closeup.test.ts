import { describe, expect, it } from "vitest";
import {
  BUBBLE_MIN,
  BUBBLE_ROW_SHARE,
  CONSOLE_PITCH_M,
  bubbleRows,
  bubbleSpacing,
  bubbleSpacingInto,
  type BubbleSpan,
  SIGN_MAX_SCALE,
  bubbleGap,
  bubbleScale,
  bubbleForm,
  bubbleGrowLimit,
  bubbleLimit,
  BUBBLE_MARGIN_PX,
  type BubbleForm,
  signOpacity,
  signPlacement,
  signScale,
  zoomRatio,
} from "@/bridge/world/closeup";
import { CONSOLES, ROOMS } from "@/bridge/world/layout";
import { WALL_H, openings } from "@/bridge/world/props/plan";

describe("signOpacity", () => {
  it("hides the signs up to 1.4x the fitted zoom", () => {
    expect(signOpacity(0.6)).toBe(0);
    expect(signOpacity(1)).toBe(0);
    expect(signOpacity(1.4)).toBe(0);
  });

  it("shows them fully from 1.8x", () => {
    expect(signOpacity(1.8)).toBe(1);
    expect(signOpacity(2.5)).toBe(1);
    expect(signOpacity(5)).toBe(1);
  });

  it("fades linearly in between", () => {
    expect(signOpacity(1.5)).toBeCloseTo(0.25);
    expect(signOpacity(1.6)).toBeCloseTo(0.5);
    expect(signOpacity(1.7)).toBeCloseTo(0.75);
  });

  it("stays hidden for a broken ratio", () => {
    expect(signOpacity(Number.NaN)).toBe(0);
  });
});

describe("bubbleScale", () => {
  it("is smallest at the fitted zoom and below", () => {
    expect(bubbleScale(1)).toBe(BUBBLE_MIN);
    expect(bubbleScale(0.6)).toBe(BUBBLE_MIN);
    expect(BUBBLE_MIN).toBeGreaterThanOrEqual(0.7);
    expect(BUBBLE_MIN).toBeLessThan(1);
  });

  it("reaches full size at 2x and stays there", () => {
    expect(bubbleScale(2)).toBe(1);
    expect(bubbleScale(5)).toBe(1);
  });

  it("grows linearly in between", () => {
    expect(bubbleScale(1.5)).toBeCloseTo((BUBBLE_MIN + 1) / 2);
    expect(bubbleScale(1.25)).toBeLessThan(bubbleScale(1.75));
  });

  it("falls back to the small size for a broken ratio", () => {
    expect(bubbleScale(Number.NaN)).toBe(BUBBLE_MIN);
  });
});

describe("zoomRatio", () => {
  it("is the zoom over the fitted zoom", () => {
    expect(zoomRatio(50, { fit: 20 })).toBe(2.5);
    expect(zoomRatio(20, { fit: 20 })).toBe(1);
  });

  it("is 1 before the fit is known", () => {
    expect(zoomRatio(50, { fit: 0 })).toBe(1);
  });
});

describe("bubbleGap", () => {
  it("lifts the bubble clear of the head, more the closer the camera", () => {
    // The head (about 0.28 m to the top of its hair) must stay below the bubble's bottom edge.
    for (const zoom of [8, 20, 50, 104]) expect(bubbleGap(zoom)).toBeGreaterThan(0.3 * zoom + 2);
    expect(bubbleGap(104)).toBeGreaterThan(bubbleGap(20));
  });

  it("never leaves a big empty gap", () => {
    expect(bubbleGap(104)).toBeLessThan(0.5 * 104 + 6);
  });
});

describe("signScale", () => {
  it("keeps the sign at its own size up close", () => {
    expect(signScale(200)).toBe(1);
  });

  it("grows a far sign so it stays readable, up to a limit", () => {
    expect(signScale(30)).toBeGreaterThan(1);
    expect(signScale(5)).toBe(SIGN_MAX_SCALE);
    expect(signScale(30)).toBeLessThanOrEqual(SIGN_MAX_SCALE);
  });

  it("never shrinks or grows as the camera comes closer", () => {
    expect(signScale(40)).toBeGreaterThanOrEqual(signScale(60));
  });
});

describe("signPlacement", () => {
  it("gives every room one sign", () => {
    const spots = ROOMS.map(signPlacement);
    const keys = new Set(spots.map((s) => s.pos.join(",")));
    expect(keys.size).toBe(ROOMS.length);
  });

  it("puts each sign on the room's door wall or just inside it, near the door", () => {
    const doors = openings();
    for (const room of ROOMS) {
      const { pos } = signPlacement(room);
      const [x, y, z] = pos;
      expect(x).toBeGreaterThanOrEqual(room.x - 0.01);
      expect(x).toBeLessThanOrEqual(room.x + room.w + 0.01);
      expect(z).toBeGreaterThanOrEqual(room.z - 0.01);
      expect(z).toBeLessThanOrEqual(room.z + room.d + 0.01);
      expect(y).toBeGreaterThan(WALL_H);
      const door = doors.find((o) => o.room.key === room.key);
      expect(door).toBeDefined();
      if (!door) continue;
      expect(Math.hypot(x - door.centre[0], z - door.centre[1])).toBeLessThan(3);
    }
  });

  it("spreads the signs of rooms facing each other across the corridor", () => {
    const spots = ROOMS.map((r) => signPlacement(r).pos);
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        expect(Math.hypot(spots[i][0] - spots[j][0], spots[i][2] - spots[j][2])).toBeGreaterThan(2.8);
      }
    }
  });

  it("keeps the sign beside the opening, not over it", () => {
    for (const o of openings()) {
      const { pos } = signPlacement(o.room);
      const along = o.axis === "x" ? pos[0] - o.centre[0] : pos[2] - o.centre[1];
      expect(Math.abs(along)).toBeGreaterThan(o.half);
    }
  });
});

describe("bubbleRows", () => {
  it("alternates the rows of neighbouring consoles along each line", () => {
    const slots = bubbleRows(CONSOLES);
    expect(Object.keys(slots).sort()).toEqual(Object.keys(CONSOLES).sort());
    const rooms = new Set(Object.values(CONSOLES).map((c) => c.room));
    for (const room of rooms) {
      const keys = Object.keys(CONSOLES).filter((k) => CONSOLES[k].room === room);
      const i = slots[keys[0]].axis === "x" ? 0 : 1;
      const sorted = keys.sort((a, b) => CONSOLES[a].pos[i] - CONSOLES[b].pos[i]);
      sorted.forEach((k, n) => {
        expect(slots[k].axis).toBe(slots[keys[0]].axis);
        if (n > 0) expect(slots[k].row, k).not.toBe(slots[sorted[n - 1]].row);
      });
    }
  });

  it("puts the five Operations consoles in rows 0, 1, 0, 1, 0 from west to east", () => {
    const slots = bubbleRows(CONSOLES);
    const ops = ["listings", "social", "daily-social", "pricing-north", "pricing-south"].map((k) => slots[k]);
    expect(ops.map((s) => s.row)).toEqual([0, 1, 0, 1, 0]);
    expect(ops.every((s) => s.axis === "x")).toBe(true);
  });

  it("carries the north wall's line on from Operations into the Ops center, and alternates the Pi deck along z", () => {
    const slots = bubbleRows(CONSOLES);
    const north = Object.keys(CONSOLES)
      .filter((k) => CONSOLES[k].room === "ops" || CONSOLES[k].room === "opscenter")
      .sort((a, b) => CONSOLES[a].pos[0] - CONSOLES[b].pos[0]);
    expect(north).toHaveLength(13);
    expect(north.map((k) => slots[k])).toEqual(north.map((_, n) => ({ row: n % 2, axis: "x" })));
    // The last Operations desk and the first Ops center desk sit 3 m apart: different rows.
    expect(slots["pricing-south"].row).not.toBe(slots.marketplace.row);
    const pi = Object.keys(CONSOLES)
      .filter((k) => CONSOLES[k].room === "pideck")
      .sort((a, b) => CONSOLES[a].pos[1] - CONSOLES[b].pos[1]);
    expect(pi).toHaveLength(4);
    expect(pi.map((k) => slots[k])).toEqual(pi.map((_, n) => ({ row: n % 2, axis: "z" })));
  });

  it("keeps lines apart when they sit on different walls", () => {
    const slots = bubbleRows({
      a: { room: "ops", pos: [0, -7.3] },
      b: { room: "ops", pos: [2, -7.3] },
      c: { room: "science", pos: [0, 7.3] },
      d: { room: "science", pos: [2, 7.3] },
    });
    expect([slots.a.row, slots.b.row, slots.c.row, slots.d.row]).toEqual([0, 1, 0, 1]);
  });

  it("never lines consoles up so tight that row neighbours' widest bubbles would overlap", () => {
    // A bubble may be 2 x pitch x BUBBLE_ROW_SHARE wide; its row neighbours stand two consoles along.
    const slots = bubbleRows(CONSOLES);
    const rooms = new Set(Object.values(CONSOLES).map((c) => c.room));
    for (const room of rooms) {
      const keys = Object.keys(CONSOLES).filter((k) => CONSOLES[k].room === room);
      const i = slots[keys[0]].axis === "x" ? 0 : 1;
      const along = keys.map((k) => CONSOLES[k].pos[i]).sort((a, b) => a - b);
      for (let n = 1; n < along.length; n++) {
        expect(along[n] - along[n - 1], room).toBeGreaterThanOrEqual(CONSOLE_PITCH_M * BUBBLE_ROW_SHARE - 1e-9);
      }
    }
  });

  it("follows a line running north to south on z", () => {
    expect(bubbleRows({ a: { room: "comms", pos: [0, 2] }, b: { room: "comms", pos: [0.1, -2] } })).toEqual({
      a: { row: 1, axis: "z" },
      b: { row: 0, axis: "z" },
    });
  });
});

describe("bubbleSpacing", () => {
  const level = { right: { x: 1, z: 0 }, up: { x: 0, z: 0 } };

  it("splits the console pitch into the run across and the rise up the screen", () => {
    // Seen at an angle: the x axis runs 0.8 right and 0.6 up the screen. 20 px per metre, 2 m apart.
    const s = bubbleSpacing(20, { x: 0.8, z: -0.6 }, { x: 0.6, z: 0.4 }, "x");
    expect(s.run).toBe(32);
    expect(s.rise).toBe(24);
    const z = bubbleSpacing(20, { x: 0.8, z: -0.6 }, { x: 0.6, z: 0.4 }, "z");
    expect([z.run, z.rise]).toEqual([24, 16]);
  });

  it("fits a status bubble between its row neighbours, two consoles along", () => {
    // 20 px per metre: row neighbours are 4 m (80 px) apart.
    const { max } = bubbleSpacing(20, level.right, level.up, "x");
    expect(max).toBeGreaterThan(50);
    expect(max).toBeLessThan(80);
    expect(bubbleSpacing(30, level.right, level.up, "x").max).toBeGreaterThan(max!);
  });

  it("keeps limiting a bubble by the geometry up close, not by the zoom ratio", () => {
    // Level front view at about 1.7x (35 px per metre): row neighbours 140 px apart, so a 14em
    // (about 135 px) line would touch; the limit stays under the spacing.
    const front = bubbleSpacing(35, level.right, level.up, "x").max!;
    expect(front).toBeLessThan(140);
    // Far closer, the limit passes any line (14em in bridge.css).
    expect(bubbleSpacing(100, level.right, level.up, "x").max).toBeGreaterThan(300);
    // Seen end on, the run shrinks and so does the limit (the rows stack instead, bridge.css).
    expect(bubbleSpacing(100, { x: 0.05, z: 1 }, { x: 0.6, z: 0 }, "x").max).toBeLessThan(20);
  });

  it("does not space or limit bubbles for a broken zoom", () => {
    expect(bubbleSpacing(0, level.right, level.up, "x")).toEqual({ run: 0, rise: 0, max: null });
    expect(bubbleSpacing(Number.NaN, level.right, level.up, "x")).toEqual({ run: 0, rise: 0, max: null });
  });

  it("fills the given result instead of making a new one", () => {
    const out: BubbleSpan = { run: 0, rise: 0, max: null };
    expect(bubbleSpacingInto(out, 20, { x: 0.8, z: -0.6 }, { x: 0.6, z: 0.4 }, "x")).toBe(out);
    expect(out).toEqual(bubbleSpacing(20, { x: 0.8, z: -0.6 }, { x: 0.6, z: 0.4 }, "x"));
    bubbleSpacingInto(out, 0, level.right, level.up, "x");
    expect(out).toEqual({ run: 0, rise: 0, max: null });
  });
});

describe("bubbleLimit", () => {
  const em = 10;
  it("keeps a status bubble between its row neighbours, never under 3em", () => {
    expect(bubbleLimit({ run: 60, rise: 0, max: 100 }, em)).toBe(100);
    expect(bubbleLimit({ run: 60, rise: 0, max: 5 }, em)).toBe(30);
  });

  it("does not limit at all once the neighbours leave room or the rows are a row apart", () => {
    expect(bubbleLimit({ run: 200, rise: 0, max: 340 }, em)).toBe(Infinity);
    expect(bubbleLimit({ run: 60, rise: 23, max: 100 }, em)).toBe(Infinity);
    expect(bubbleLimit({ run: 20, rise: 12, max: 30 }, em)).toBe(Infinity);
    expect(bubbleLimit({ run: 60, rise: 22, max: 100 }, em)).toBe(100);
    expect(bubbleLimit({ run: 0, rise: 0, max: null }, em)).toBe(Infinity);
  });

  it("asks for a margin before a bubble may grow", () => {
    const span = { run: 60, rise: 0, max: 100 };
    expect(bubbleGrowLimit(span, em)).toBe(100 - 2 * BUBBLE_MARGIN_PX);
    // Just past the rise that lifts the rows apart: enough to hold a long line, not yet to start one.
    expect(bubbleLimit({ run: 60, rise: 23, max: 100 }, em)).toBe(Infinity);
    expect(bubbleGrowLimit({ run: 60, rise: 23, max: 100 }, em)).toBeLessThan(100);
    expect(bubbleGrowLimit({ run: 60, rise: 23 + BUBBLE_MARGIN_PX, max: 100 }, em)).toBe(Infinity);
  });
});

describe("bubbleForm", () => {
  const widths = { full: 100, word: 50 };

  it("shows the longest form that fits", () => {
    expect(bubbleForm("dots", widths, 120, 110)).toBe("full");
    expect(bubbleForm("dots", widths, 80, 70)).toBe("word");
    expect(bubbleForm("dots", widths, 30, 24)).toBe("dots");
  });

  it("drops to a shorter form as soon as the current one no longer fits", () => {
    expect(bubbleForm("full", widths, 99, 93)).toBe("word");
    expect(bubbleForm("word", widths, 49, 43)).toBe("dots");
    expect(bubbleForm("full", widths, 40, 34)).toBe("dots");
  });

  it("does not flicker while the room hovers around a form's width", () => {
    let form: BubbleForm = "full";
    const seen: BubbleForm[] = [];
    for (const limit of [101, 99, 101, 99, 101, 105]) {
      form = bubbleForm(form, widths, limit, limit - 6);
      seen.push(form);
    }
    expect(seen).toEqual(["full", "word", "word", "word", "word", "word"]);
    expect(bubbleForm(form, widths, 106, 100)).toBe("full");
  });
});
