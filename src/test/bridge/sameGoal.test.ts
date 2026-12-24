import { describe, it, expect } from "vitest";
import { sameCrewProps, sameGoal } from "@/bridge/world/sameGoal";
import { crewGoals, type CrewGoal } from "@/bridge/world/crew";
import { stationViews } from "@/bridge/view";
import { STATIONS } from "@/bridge/stations";
import type { BridgeState } from "@/bridge/types";

const goal = (over: Partial<CrewGoal> = {}): CrewGoal => ({
  id: "social",
  station: "social",
  division: "operations",
  room: "lounge",
  pos: [11.75, 2.7],
  facing: 0,
  pose: "sofa",
  bubble: null,
  alert: false,
  activity: "sofa",
  ...over,
});

describe("sameGoal", () => {
  it("is true for a fresh goal with the same content", () => {
    expect(sameGoal(goal(), goal({ pos: [11.75, 2.7] }))).toBe(true);
  });

  it("is false when anything the figure shows changes", () => {
    const changes: Partial<CrewGoal>[] = [
      { pos: [12.65, 2.7] },
      { pos: [11.75, 2.8] },
      { facing: Math.PI },
      { pose: "sit" },
      { bubble: "Reading files" },
      { alert: true },
      { activity: "chat" },
      { pairWith: "listings" },
      { room: "ops" },
      { division: "science" },
      { station: "listings" },
      { id: "away-1" },
    ];
    for (const c of changes) expect(sameGoal(goal(), goal(c))).toBe(false);
  });

  it("compares every CrewGoal field, so a new field cannot be silently ignored", () => {
    // Every field set. Typed as Required so a field added to CrewGoal fails to compile here.
    const full: Required<CrewGoal> = {
      id: "social",
      station: "social",
      division: "operations",
      room: "lounge",
      pos: [11.75, 2.7],
      facing: 0,
      pose: "chat",
      bubble: "Working",
      alert: false,
      activity: "chat",
      pairWith: "listings",
    };
    // One different value per field (pos once per coordinate).
    const other: { [K in keyof Required<CrewGoal>]: CrewGoal[K][] } = {
      id: ["away-1"],
      station: ["listings"],
      division: ["science"],
      room: ["ops"],
      pos: [[12.65, 2.7], [11.75, 2.8]],
      facing: [Math.PI],
      pose: ["sofa"],
      bubble: [null],
      alert: [true],
      activity: ["sofa"],
      pairWith: ["captain"],
    };
    expect(Object.keys(other).sort()).toEqual(Object.keys(full).sort());
    expect(sameGoal(full, { ...full, pos: [...full.pos] })).toBe(true);
    for (const key of Object.keys(other) as (keyof CrewGoal)[]) {
      for (const value of other[key]) {
        expect(sameGoal(full, { ...full, [key]: value }), `changing ${key}`).toBe(false);
        expect(sameGoal({ ...full, [key]: value }, full), `changing ${key}`).toBe(false);
      }
    }
    // Every key crewGoals actually produces is covered above.
    const now = 1793455320;
    const seen = new Set<string>();
    for (let t = 0; t < 600; t += 7) {
      const st: BridgeState = { now: now + t, pcLastSeen: now + t, stations: {}, log: [] };
      for (const g of crewGoals(stationViews(st, STATIONS), now + t)) Object.keys(g).forEach((k) => seen.add(k));
    }
    for (const k of seen) expect(Object.keys(full), `crewGoals field ${k}`).toContain(k);
  });
});

describe("sameCrewProps", () => {
  const props = (over: Record<string, unknown> = {}) => ({
    goal: goal(),
    look: 4,
    hasDesk: false,
    focused: false,
    bubbleSlot: SHARED.slot,
    positions: SHARED.positions,
    departures: SHARED.departures,
    pace: SHARED.pace,
    replicator: SHARED.replicator,
    cheer: 0,
    sparks: SHARED.sparks,
    onSelect: SHARED.onSelect,
    ...over,
  });
  // World hands every figure the same shared objects and a stable bubble slot from BUBBLE_ROWS.
  const SHARED = {
    positions: new Map(),
    departures: {},
    pace: {},
    replicator: {},
    sparks: {},
    onSelect: () => {},
    slot: { row: 0, axis: "x" as const },
  };

  it("skips a re-render when only the goal object is new", () => {
    expect(sameCrewProps(props(), props({ goal: goal() }))).toBe(true);
  });

  it("re-renders when the goal or another prop changes", () => {
    expect(sameCrewProps(props(), props({ goal: goal({ pos: [0, 0] }) }))).toBe(false);
    expect(sameCrewProps(props(), props({ focused: true }))).toBe(false);
    expect(sameCrewProps(props(), props({ cheer: 1 }))).toBe(false);
    expect(sameCrewProps(props(), props({ onSelect: () => {} }))).toBe(false);
    expect(sameCrewProps(props(), props({ bubbleSlot: { row: 1, axis: "x" } }))).toBe(false);
  });

  it("keeps most figures still when one idle station changes spot between polls", () => {
    // Over a minute of 3 s polls with every live station idle, count how many goals change per poll.
    const state = (now: number): BridgeState => {
      const stations: BridgeState["stations"] = {};
      return { now, pcLastSeen: now, stations, log: [] };
    };
    const start = 1793455320;
    let worst = 0;
    let before = crewGoals(stationViews(state(start), STATIONS), start);
    for (let t = start + 3; t <= start + 60; t += 3) {
      const after = crewGoals(stationViews(state(t), STATIONS), t);
      const byId = new Map(before.map((g) => [g.id, g]));
      const changed = after.filter((g) => !byId.has(g.id) || !sameGoal(byId.get(g.id) as CrewGoal, g)).length;
      worst = Math.max(worst, changed);
      before = after;
    }
    expect(worst).toBeLessThan(STATIONS.length / 2);
  });
});
