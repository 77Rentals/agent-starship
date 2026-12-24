import { describe, expect, it } from "vitest";
import {
  CHEER_S,
  CHESS_BEAT,
  REPLICATOR_GLOW_S,
  chatSpeaking,
  chessMove,
  chessReach,
  chessSide,
  fistPump,
  keepsCup,
  propSide,
  postureOf,
  replicatorStep,
  restYaw,
  sip,
  stretchPose,
  waveAt,
} from "@/bridge/world/poses";

const range = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let t = from; t < to; t += step) out.push(t);
  return out;
};

describe("postureOf", () => {
  it("seats console work, sofa, chess and reading; lays naps down; the rest stand", () => {
    for (const p of ["sit", "sofa", "chess", "reading"] as const) expect(postureOf(p)).toBe("seated");
    expect(postureOf("nap")).toBe("lying");
    for (const p of ["lounge", "hologram", "replicator", "window", "chat", "stretch"] as const) expect(postureOf(p)).toBe("standing");
  });
});

describe("restYaw", () => {
  it("turns a napper's back to the pillow so they lie down head first toward it", () => {
    expect(restYaw("nap", 0.5)).toBeCloseTo(0.5 + Math.PI);
    expect(restYaw("sofa", 0.5)).toBe(0.5);
  });
});

describe("chess", () => {
  it("alternates sides every beat and walks through every piece of a side", () => {
    const sides = range(0, CHESS_BEAT * 24, CHESS_BEAT).map((t) => chessMove(t + 0.1).side);
    sides.forEach((s, i) => expect(s).toBe(i % 2));
    const pieces = new Set(range(0, CHESS_BEAT * 24, CHESS_BEAT).map((t) => chessMove(t + 0.1).piece));
    expect(pieces.size).toBe(12);
    range(0, CHESS_BEAT * 24, CHESS_BEAT).forEach((t) => {
      const m = chessMove(t + 0.1);
      expect(m.piece >= m.side * 6 && m.piece < m.side * 6 + 6).toBe(true);
    });
  });

  it("moves a piece out and back early in the beat, then rests", () => {
    expect(chessMove(0).k).toBeCloseTo(0);
    const peak = Math.max(...range(0, CHESS_BEAT, 0.05).map((t) => chessMove(t).k));
    expect(peak).toBeGreaterThan(0.95);
    expect(chessMove(CHESS_BEAT - 0.1).k).toBeCloseTo(0);
  });

  it("reaches with the hand only on its own side's beat, while the piece moves", () => {
    for (const t of range(0, CHESS_BEAT * 6, 0.1)) {
      const { side, k } = chessMove(t);
      expect(chessReach(t, side === 0 ? 1 : 0)).toBe(0);
      if (k > 0.2) expect(chessReach(t, side)).toBeGreaterThan(0.3);
    }
  });

  it("tells which side of the table a seat is on", () => {
    // Pieces of side 0 start on the table's local -z half.
    expect(chessSide([3.9, -8.0], [3.9, -7.3], 0)).toBe(0);
    expect(chessSide([3.9, -6.6], [3.9, -7.3], 0)).toBe(1);
    expect(chessSide([3.9, -8.0], [3.9, -7.3], Math.PI)).toBe(1);
  });
});

describe("chatSpeaking", () => {
  it("has exactly one partner talking at a time, taking turns", () => {
    let switches = 0;
    let last = chatSpeaking(0, "newsletter", "social");
    for (const t of range(0, 60, 0.25)) {
      const a = chatSpeaking(t, "newsletter", "social");
      const b = chatSpeaking(t, "social", "newsletter");
      expect(a).not.toBe(b);
      if (a !== last) switches++;
      last = a;
    }
    expect(switches).toBeGreaterThan(8);
  });
});

describe("sip", () => {
  it("stays between 0 and 1, lifts the mug every few seconds and rests most of the time", () => {
    const xs = range(0, 30, 0.05).map((t) => sip(t, 1.3));
    xs.forEach((x) => {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    });
    expect(Math.max(...xs)).toBeGreaterThan(0.9);
    expect(xs.filter((x) => x < 0.1).length / xs.length).toBeGreaterThan(0.5);
    // Several sips in 30 seconds.
    let sips = 0;
    xs.forEach((x, i) => {
      if (i && x > 0.5 && xs[i - 1] <= 0.5) sips++;
    });
    expect(sips).toBeGreaterThanOrEqual(3);
  });
});

describe("replicatorStep", () => {
  it("glows first, then the hand reaches in and a cup appears, then the glow ends", () => {
    expect(replicatorStep(0)).toMatchObject({ glow: true, cup: false });
    expect(replicatorStep(0.2).reach).toBe(0);
    expect(replicatorStep(1.4).reach).toBeGreaterThan(0.5);
    expect(replicatorStep(1.4).cup).toBe(false);
    expect(replicatorStep(2.0).cup).toBe(true);
    expect(replicatorStep(REPLICATOR_GLOW_S + 0.1)).toMatchObject({ glow: false, cup: true, reach: 0 });
    expect(replicatorStep(30)).toMatchObject({ glow: false, cup: true, reach: 0 });
  });
});

describe("keepsCup", () => {
  it("keeps a fetched cup for one-handed activities and drops it for the rest", () => {
    expect(keepsCup("sofa")).toBe(true);
    expect(keepsCup("chat")).toBe(true);
    expect(keepsCup("replicator")).toBe(true);
    for (const p of ["reading", "chess", "nap", "stretch", "window", "sit", "hologram"] as const) expect(keepsCup(p)).toBe(false);
  });
});

describe("stretchPose", () => {
  it("raises the arms, bends both ways while up, then rests with the arms down", () => {
    const xs = range(0, 9, 0.05).map((t) => stretchPose(t, 0));
    xs.forEach(({ up, bend }) => {
      expect(up).toBeGreaterThanOrEqual(0);
      expect(up).toBeLessThanOrEqual(1);
      expect(Math.abs(bend)).toBeLessThanOrEqual(up + 1e-9);
    });
    expect(Math.max(...xs.map((x) => x.up))).toBeGreaterThan(0.99);
    expect(Math.min(...xs.map((x) => x.up))).toBeLessThan(0.01);
    expect(Math.max(...xs.map((x) => x.bend))).toBeGreaterThan(0.8);
    expect(Math.min(...xs.map((x) => x.bend))).toBeLessThan(-0.8);
  });
});

describe("propSide", () => {
  it("puts the role prop in the hand on the camera's side, for wide and tall screens", () => {
    for (const az of [-0.55, -1.15]) {
      // Operations desks face north, away from the camera: the figure's +x hand is toward it.
      expect(propSide(Math.PI, az)).toBe(1);
      // Science desks face south, toward the camera, which sits off to the west.
      expect(propSide(0, az)).toBe(-1);
      // The captain faces east, so the camera is on their right, the -x side.
      expect(propSide(Math.PI / 2, az)).toBe(-1);
    }
  });
});

describe("fistPump", () => {
  it("raises the arm, pumps, and is down again by CHEER_S (about 0.8 s)", () => {
    expect(CHEER_S).toBeGreaterThanOrEqual(0.7);
    expect(CHEER_S).toBeLessThanOrEqual(0.9);
    expect(fistPump(0).raise).toBe(0);
    expect(fistPump(0.35).raise).toBe(1);
    expect(fistPump(CHEER_S).raise).toBe(0);
    expect(fistPump(CHEER_S + 1).raise).toBe(0);
    const pumps = range(0, CHEER_S, 0.01).map((t) => fistPump(t).pump);
    expect(Math.max(...pumps)).toBeGreaterThan(0.8);
    expect(Math.min(...pumps)).toBeGreaterThanOrEqual(0);
  });
});

describe("waveAt", () => {
  it("waves now and then, not all the time", () => {
    const samples = range(0, 60, 0.05).map((t) => waveAt(t, 1.3));
    const waving = samples.filter((w) => w > 0.5).length / samples.length;
    expect(waving).toBeGreaterThan(0.1);
    expect(waving).toBeLessThan(0.5);
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...samples)).toBeLessThanOrEqual(1);
  });
});
