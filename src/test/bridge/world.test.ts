import { describe, it, expect } from "vitest";
import stationsJson from "@/bridge/stations.json";
import type { BridgeState, StationMeta, StationView } from "@/bridge/types";
import { stationViews } from "@/bridge/view";
import {
  ACTIVITY_SPOTS,
  CONSOLES,
  CORRIDOR,
  CORRIDOR_HALF_WIDTH,
  FURNITURE,
  LOUNGE_SPOTS,
  ROBOT_LOOP,
  ROOM_ORDER,
  ROOMS,
  SHUTTLE_FACING,
  SHUTTLE_SPOTS,
  roomAt,
  route,
  type ActivityKind,
  type RoomKey,
  type Vec,
} from "@/bridge/world/layout";
import { crewCounts, crewGoals, greeting } from "@/bridge/world/crew";

const stations = stationsJson as StationMeta[];

const EXPECTED_ROOM: Record<string, RoomKey> = {
  captain: "bridge",
  listings: "ops",
  social: "ops",
  "daily-social": "ops",
  "pricing-north": "ops",
  "pricing-south": "ops",
  "blog": "science",
  "newsletter": "science",
  "seo-audit": "science",
  outreach: "science",
  "away-team": "shuttle",
  "chat-bot": "comms",
  lookout: "comms",
  "ops-lead": "opscenter",
  marketplace: "opscenter",
  orders: "opscenter",
  partners: "opscenter",
  "data-sync": "opscenter",
  revenue: "opscenter",
  customers: "opscenter",
  channels: "opscenter",
  "home-server": "pideck",
  "ai-scout": "pideck",
  clips: "pideck",
  portrait: "pideck",
};

const PI = stations.filter((s) => s.machine === "pi").map((s) => s.key);

const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function distToPolyline(p: Vec, line: Vec[]): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / len2));
    best = Math.min(best, dist(p, [ax + t * dx, az + t * dz]));
  }
  return best;
}

const sameVec = (a: Vec, b: Vec) => a[0] === b[0] && a[1] === b[1];
const onCorridor = (p: Vec) => CORRIDOR.some((c) => sameVec(c, p));

function blankState(over: Partial<BridgeState> = {}): BridgeState {
  const s: BridgeState["stations"] = {};
  for (const st of stations) {
    s[st.key] = { status: "idle", label: null, target: null, count: 0, lastActivity: null, lastStart: null, lastEnd: null };
  }
  return { now: 1793455320, pcLastSeen: 1793455300, stations: s, log: [], ...over };
}

function viewsWith(key: string, patch: Partial<BridgeState["stations"][string]>): StationView[] {
  const state = blankState();
  state.stations[key] = { ...state.stations[key], ...patch };
  return stationViews(state, stations);
}

describe("ship layout", () => {
  it("lists every room exactly once in the on-screen room order", () => {
    expect([...ROOM_ORDER].sort()).toEqual(ROOMS.map((r) => r.key).sort());
    expect(ROOM_ORDER).toEqual(["bridge", "opscenter", "ops", "science", "shuttle", "pideck", "lounge", "engineering", "comms"]);
  });

  it("has the nine rooms, none overlapping and each with a gap round it", () => {
    expect(ROOMS.map((r) => r.name).sort()).toEqual(
      ["Bridge", "Comms", "Crew lounge", "Engineering", "Ops center", "Operations", "Pi deck", "Science lab", "Shuttle bay"].sort(),
    );
    const gap = 0.5;
    for (const a of ROOMS) {
      for (const b of ROOMS) {
        if (a === b) continue;
        const apart = a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.z + a.d + gap <= b.z || b.z + b.d + gap <= a.z;
        expect(apart, `${a.key} vs ${b.key}`).toBe(true);
      }
    }
  });

  it("puts every door on its room edge, joined to the corridor", () => {
    for (const r of ROOMS) {
      const [dx, dz] = r.door;
      const onEdge =
        ((dx === r.x || dx === r.x + r.w) && dz >= r.z && dz <= r.z + r.d) ||
        ((dz === r.z || dz === r.z + r.d) && dx >= r.x && dx <= r.x + r.w);
      expect(onEdge, r.key).toBe(true);
      expect(distToPolyline(r.door, CORRIDOR)).toBeLessThanOrEqual(CORRIDOR_HALF_WIDTH + 1e-9);
    }
  });

  it("keeps the corridor one straight spine", () => {
    expect(CORRIDOR.length).toBeGreaterThan(2);
    for (const p of CORRIDOR) expect(p[1]).toBe(0);
    const xs = CORRIDOR.map((p) => p[0]);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it("gives every station a console in the room from the spec", () => {
    expect(stations).toHaveLength(25);
    expect(Object.keys(CONSOLES).sort()).toEqual(stations.map((s) => s.key).sort());
    expect(Object.keys(EXPECTED_ROOM).sort()).toEqual(stations.map((s) => s.key).sort());
    for (const [key, room] of Object.entries(EXPECTED_ROOM)) {
      expect(CONSOLES[key].room, key).toBe(room);
    }
  });

  it("lines the eight Ops center consoles up 2 m apart, and the four Pi deck consoles at least 1.7 m apart", () => {
    const line = (room: RoomKey, axis: 0 | 1) => {
      const desks = Object.values(CONSOLES).filter((c) => c.room === room);
      const across = desks.map((c) => c.pos[1 - axis]);
      expect(Math.max(...across) - Math.min(...across), room).toBeLessThan(1e-9);
      const along = desks.map((c) => c.pos[axis]).sort((a, b) => a - b);
      return { count: desks.length, gaps: along.slice(1).map((v, i) => v - along[i]) };
    };
    const ops = line("opscenter", 0);
    expect(ops.count).toBe(8);
    for (const g of ops.gaps) expect(g).toBeCloseTo(2);
    const pi = line("pideck", 1);
    expect(pi.count).toBe(4);
    for (const g of pi.gaps) expect(g).toBeGreaterThanOrEqual(1.7);
  });

  it("keeps consoles and lounge spots inside their rooms and apart", () => {
    for (const [key, c] of Object.entries(CONSOLES)) {
      expect(roomAt(c.pos), key).toBe(c.room);
    }
    LOUNGE_SPOTS.forEach((p, i) => expect(roomAt(p), `lounge ${i}`).toBe("lounge"));
    SHUTTLE_SPOTS.forEach((p, i) => expect(roomAt(p), `shuttle ${i}`).toBe("shuttle"));

    const consoles = Object.entries(CONSOLES);
    for (let i = 0; i < consoles.length; i++) {
      for (let j = i + 1; j < consoles.length; j++) {
        expect(dist(consoles[i][1].pos, consoles[j][1].pos), `${consoles[i][0]} / ${consoles[j][0]}`).toBeGreaterThanOrEqual(1.2);
      }
    }
    expect(LOUNGE_SPOTS.length).toBeGreaterThanOrEqual(13);
    expect(SHUTTLE_SPOTS.length).toBe(6);
    for (const spots of [LOUNGE_SPOTS, SHUTTLE_SPOTS]) {
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          expect(dist(spots[i], spots[j])).toBeGreaterThanOrEqual(0.9);
        }
      }
    }
  });

  it("has an Engineering room with a door on the corridor and no consoles", () => {
    const eng = ROOMS.find((r) => r.key === "engineering");
    expect(eng).toBeDefined();
    expect(eng!.accent).toBe("#3FC1C9");
    expect(Object.values(CONSOLES).some((c) => c.room === "engineering")).toBe(false);
    expect(eng!.door[1] === eng!.z || eng!.door[1] === eng!.z + eng!.d).toBe(true);
    expect(CORRIDOR.some((c) => c[0] === eng!.door[0])).toBe(true);
    expect(distToPolyline(eng!.door, CORRIDOR)).toBeLessThanOrEqual(CORRIDOR_HALF_WIDTH + 1e-9);
  });

  it("gives the cleaning robot a closed lap inside the corridor, end to end", () => {
    expect(ROBOT_LOOP.length).toBeGreaterThanOrEqual(4);
    const xs = CORRIDOR.map((c) => c[0]);
    for (const p of ROBOT_LOOP) {
      expect(Math.abs(p[1])).toBeLessThan(CORRIDOR_HALF_WIDTH);
      expect(p[0]).toBeGreaterThanOrEqual(Math.min(...xs));
      expect(p[0]).toBeLessThanOrEqual(Math.max(...xs));
    }
    const lap = ROBOT_LOOP.map((p) => p[0]);
    expect(Math.min(...lap)).toBeLessThanOrEqual(Math.min(...xs) + 1);
    expect(Math.max(...lap)).toBeGreaterThanOrEqual(Math.max(...xs) - 1);
    expect(sameVec(ROBOT_LOOP[0], ROBOT_LOOP[ROBOT_LOOP.length - 1])).toBe(false);
  });

  it("has a Pi deck with a rest corner of its own: a solo spot per Pi crew member and a spare", () => {
    const rest = ACTIVITY_SPOTS.filter((a) => a.room === "pideck");
    expect(rest.length).toBeGreaterThanOrEqual(Math.max(3, PI.length + 1));
    for (const a of rest) expect(a.pair, a.id).toBeUndefined();
    expect(new Set(rest.map((a) => a.kind)).size).toBeGreaterThanOrEqual(3);
  });

  it("lists the new rooms' pieces for the scene to draw", () => {
    const kinds = (room: RoomKey) => FURNITURE.filter((f) => f.room === room).map((f) => f.kind);
    expect(kinds("opscenter")).toContain("wall-board");
    for (const k of ["server-rack", "pi-board", "portrait-frame", "clapper", "rest-bench"]) expect(kinds("pideck")).toContain(k);
  });

  it("finds no room in the corridor", () => {
    expect(roomAt([0, 0])).toBeNull();
    expect(roomAt([100, 100])).toBeNull();
  });
});

describe("activity spots and furniture", () => {
  const count = (k: ActivityKind) => ACTIVITY_SPOTS.filter((a) => a.kind === k).length;
  /** The furniture an activity spot belongs to; a sofa spot may sit on the Pi deck's rest bench. */
  const OWNER: Partial<Record<ActivityKind, string[]>> = {
    sofa: ["sofa", "rest-bench"],
    replicator: ["replicator"],
    chess: ["chess-table"],
    window: ["window"],
    reading: ["armchair"],
    nap: ["bench"],
  };

  it("keeps every spot inside its room, with a unique id and apart from the others", () => {
    expect(new Set(ACTIVITY_SPOTS.map((a) => a.id)).size).toBe(ACTIVITY_SPOTS.length);
    for (const a of ACTIVITY_SPOTS) expect(roomAt(a.pos), a.id).toBe(a.room);
    for (let i = 0; i < ACTIVITY_SPOTS.length; i++) {
      for (let j = i + 1; j < ACTIVITY_SPOTS.length; j++) {
        const a = ACTIVITY_SPOTS[i];
        const b = ACTIVITY_SPOTS[j];
        expect(dist(a.pos, b.pos), `${a.id} / ${b.id}`).toBeGreaterThanOrEqual(0.85);
      }
    }
  });

  it("offers enough of each activity", () => {
    expect(count("sofa")).toBeGreaterThanOrEqual(4);
    expect(count("replicator")).toBeGreaterThanOrEqual(1);
    expect(count("chess")).toBeGreaterThanOrEqual(2);
    expect(count("window")).toBeGreaterThanOrEqual(2);
    expect(count("reading")).toBeGreaterThanOrEqual(2);
    expect(count("chat")).toBeGreaterThanOrEqual(4);
    expect(count("stretch")).toBeGreaterThanOrEqual(2);
    expect(count("nap")).toBeGreaterThanOrEqual(2);
    // Room for every idle lounge crew member at once, plus the spare solo spot the planner's ring needs.
    const lounge = stations.filter((s) => !s.comingSoon && s.machine !== "pi").length;
    expect(lounge).toBe(19);
    expect(ACTIVITY_SPOTS.filter((a) => a.room !== "pideck" && !a.pair).length).toBeGreaterThanOrEqual(lounge + 1);
    expect(ACTIVITY_SPOTS.filter((a) => a.room === "lounge").length).toBeGreaterThan(ACTIVITY_SPOTS.length / 2);
  });

  it("makes chess and chat spots reciprocal pairs that face each other", () => {
    for (const a of ACTIVITY_SPOTS) {
      const paired = a.kind === "chess" || a.kind === "chat";
      expect(a.pair !== undefined, a.id).toBe(paired);
      if (!a.pair) continue;
      const mate = ACTIVITY_SPOTS.find((b) => b.id === a.pair)!;
      expect(mate.pair, a.id).toBe(a.id);
      expect(mate.kind).toBe(a.kind);
      expect(mate.room).toBe(a.room);
      const toMate = Math.atan2(mate.pos[0] - a.pos[0], mate.pos[1] - a.pos[1]);
      const diff = Math.abs(Math.atan2(Math.sin(toMate - a.facing), Math.cos(toMate - a.facing)));
      expect(diff, `${a.id} faces ${mate.id}`).toBeLessThan(0.01);
    }
  });

  it("keeps furniture inside its room", () => {
    expect(FURNITURE.length).toBeGreaterThan(20);
    for (const f of FURNITURE) expect(roomAt(f.pos), `${f.kind} ${f.pos}`).toBe(f.room);
  });

  it("puts each sofa, chair, bench, table, window and replicator spot on its piece", () => {
    for (const a of ACTIVITY_SPOTS) {
      const owner = OWNER[a.kind];
      if (!owner) continue;
      const near = Math.min(...FURNITURE.filter((f) => owner.includes(f.kind) && f.room === a.room).map((f) => dist(f.pos, a.pos)));
      expect(near, a.id).toBeLessThanOrEqual(1.0);
    }
  });

  it("keeps furniture off consoles, spots, doors and the corridor", () => {
    const spots: { id: string; pos: Vec; kind?: ActivityKind }[] = [
      ...Object.entries(CONSOLES).map(([id, c]) => ({ id, pos: c.pos })),
      ...ACTIVITY_SPOTS.map((a) => ({ id: a.id, pos: a.pos, kind: a.kind })),
      ...SHUTTLE_SPOTS.map((pos, i) => ({ id: `shuttle-${i}`, pos })),
      ...ROOMS.map((r) => ({ id: `door-${r.key}`, pos: r.door })),
    ];
    for (const f of FURNITURE) {
      expect(distToPolyline(f.pos, CORRIDOR), `${f.kind} ${f.pos} in the corridor`).toBeGreaterThanOrEqual(0.8);
      for (const s of spots) {
        if (dist(f.pos, s.pos) >= 0.8) continue;
        // the one piece an activity spot belongs to is the nearest of its owner kind
        const owner = s.kind ? OWNER[s.kind] : undefined;
        const nearest = owner
          ? FURNITURE.filter((g) => owner.includes(g.kind)).reduce((a, b) => (dist(a.pos, s.pos) <= dist(b.pos, s.pos) ? a : b))
          : null;
        expect(nearest === f, `${f.kind} ${f.pos} blocks ${s.id}`).toBe(true);
      }
    }
  });
});

describe("route", () => {
  const room = (k: RoomKey) => ROOMS.find((r) => r.key === k)!;

  it("returns just the target inside one room", () => {
    const to = CONSOLES.social.pos;
    expect(route(CONSOLES.listings.pos, to)).toEqual([to]);
  });

  it("goes through both doors and only corridor points between them", () => {
    const from = CONSOLES.listings.pos;
    const to = CONSOLES["blog"].pos;
    const r = route(from, to);
    expect(r[0]).toEqual(from);
    expect(r[r.length - 1]).toEqual(to);
    expect(sameVec(r[1], room("ops").door)).toBe(true);
    expect(sameVec(r[r.length - 2], room("science").door)).toBe(true);
    for (const p of r.slice(2, r.length - 2)) expect(onCorridor(p)).toBe(true);
  });

  it("walks the corridor in order across the whole ship, both ways", () => {
    const r = route(CONSOLES["chat-bot"].pos, CONSOLES.captain.pos);
    const xs = r.filter(onCorridor).map((p) => p[0]);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(xs[0]).toBe(CORRIDOR[0][0]);
    expect(xs[xs.length - 1]).toBe(CORRIDOR[CORRIDOR.length - 1][0]);
    const back = route(CONSOLES.captain.pos, CONSOLES["chat-bot"].pos);
    expect(back.filter(onCorridor).map((p) => p[0])).toEqual([...xs].reverse());
  });

  it("keeps every step inside a room or on the corridor", () => {
    const targets: Vec[] = [
      ...Object.values(CONSOLES).map((c) => c.pos),
      ...LOUNGE_SPOTS,
      ...ACTIVITY_SPOTS.map((a) => a.pos),
      ...SHUTTLE_SPOTS,
    ];
    const origins: Vec[] = [
      CONSOLES.captain.pos,
      CONSOLES.listings.pos,
      LOUNGE_SPOTS[0],
      SHUTTLE_SPOTS[0],
      CONSOLES.lookout.pos,
    ];
    for (const from of origins) {
      for (const to of targets) {
        const pts = route(from, to);
        expect(sameVec(pts[pts.length - 1], to)).toBe(true);
        for (let i = 0; i < pts.length - 1; i++) {
          for (let s = 0; s <= 10; s++) {
            const t = s / 10;
            const p: Vec = [
              pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t,
              pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t,
            ];
            const ok = roomAt(p) !== null || distToPolyline(p, CORRIDOR) <= CORRIDOR_HALF_WIDTH + 1e-9;
            expect(ok, `${from} to ${to} at ${p}`).toBe(true);
          }
        }
      }
    }
  });

  it("never emits a zero-length segment", () => {
    const spots: Vec[] = [
      ...Object.values(CONSOLES).map((c) => c.pos),
      ...LOUNGE_SPOTS,
      ...ACTIVITY_SPOTS.map((a) => a.pos),
      ...SHUTTLE_SPOTS,
    ];
    for (const from of spots) {
      for (const to of spots) {
        const pts = route(from, to);
        for (let i = 1; i < pts.length; i++) {
          expect(sameVec(pts[i], pts[i - 1]), `${from} to ${to} at ${i}`).toBe(false);
        }
      }
    }
  });

  it("only crosses a room boundary at that room's door", () => {
    const spots: Vec[] = [
      ...Object.values(CONSOLES).map((c) => c.pos),
      ...LOUNGE_SPOTS,
      ...ACTIVITY_SPOTS.map((a) => a.pos),
      ...SHUTTLE_SPOTS,
      [0, 0],
      [-1, 0.7],
    ];
    for (const from of spots) {
      for (const to of spots) {
        const pts = route(from, to);
        for (let i = 0; i < pts.length - 1; i++) {
          const rooms = new Set<RoomKey | null>();
          for (let s = 0; s <= 10; s++) {
            const t = s / 10;
            rooms.add(roomAt([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]));
          }
          for (const key of rooms) {
            if (key === null || rooms.size === 1) continue;
            const door = room(key).door;
            expect(sameVec(pts[i], door) || sameVec(pts[i + 1], door), `${from} to ${to}: ${key}`).toBe(true);
          }
        }
      }
    }
  });

  it("does not backtrack when starting in the corridor", () => {
    const to = CONSOLES.captain.pos;
    for (const from of [[-1, 0], [-1, 0.8], [6, -0.5]] as Vec[]) {
      const r = route(from, to);
      for (const p of r) expect(p[0]).toBeGreaterThanOrEqual(from[0] - 1e-9);
    }
    const west = route([-1, 0], CONSOLES.listings.pos);
    for (const p of west) expect(p[0]).toBeLessThanOrEqual(-1 + 1e-9);
    const r = route([-1, 0], CONSOLES["away-team"].pos);
    expect(r[1][0]).toBeGreaterThanOrEqual(-1);
  });

  it("handles a start in the corridor", () => {
    const r = route([0, 0], CONSOLES.captain.pos);
    expect(sameVec(r[r.length - 1], CONSOLES.captain.pos)).toBe(true);
    expect(r.length).toBeGreaterThan(1);
  });
});

const NOW = 1793455320;

describe("crewGoals", () => {
  const goalOf = (goals: ReturnType<typeof crewGoals>, id: string) => goals.find((g) => g.id === id)!;

  it("gives every station one goal", () => {
    const goals = crewGoals(stationViews(blankState(), stations), NOW);
    expect(goals.map((g) => g.id)).toEqual(stations.map((s) => s.key));
  });

  it("sits a working station at its console with its text", () => {
    const g = goalOf(crewGoals(viewsWith("social", { status: "working", label: "command", count: 1 }), NOW), "social");
    expect(g).toMatchObject({
      station: "social",
      division: "operations",
      room: "ops",
      pos: CONSOLES.social.pos,
      facing: CONSOLES.social.facing,
      pose: "sit",
      bubble: "Running a command",
      alert: false,
    });
  });

  it("raises the alert for a waiting station", () => {
    const g = goalOf(crewGoals(viewsWith("newsletter", { status: "waiting", count: 1 }), NOW), "newsletter");
    expect(g).toMatchObject({ pose: "sit", bubble: "Needs you", alert: true, room: "science" });
  });

  it("sends an idle station to the spot of its off-duty activity", () => {
    const goals = crewGoals(stationViews(blankState(), stations), NOW);
    const idle = goals.filter((g) => g.pose !== "hologram");
    expect(idle.length).toBe(stations.filter((s) => !s.comingSoon).length);
    for (const g of idle) {
      const spot = ACTIVITY_SPOTS.find((a) => a.pos === g.pos)!;
      expect(spot, g.id).toBeDefined();
      expect(g).toMatchObject({ room: spot.room, facing: spot.facing, pose: spot.kind, activity: spot.kind, bubble: null, alert: false });
      if (spot.pair) {
        const mate = goals.find((o) => o.pairWith === g.id);
        expect(g.pairWith, g.id).toBe(mate?.id);
        expect(mate?.pos).toEqual(ACTIVITY_SPOTS.find((a) => a.id === spot.pair)!.pos);
      } else {
        expect(g.pairWith).toBeUndefined();
      }
    }
    expect(new Set(idle.map((g) => g.pos.join(","))).size).toBe(idle.length);
  });

  it("keeps idle Pi crew on the Pi deck, each on its own rest spot, and everyone else off it", () => {
    for (let t = 0; t < 600; t += 7) {
      const goals = crewGoals(stationViews(blankState(), stations), NOW + t);
      for (const g of goals) {
        if (PI.includes(g.station)) {
          expect(g.room, `${g.id} at +${t}`).toBe("pideck");
          expect(roomAt(g.pos)).toBe("pideck");
          expect(g.activity).toBeDefined();
          expect(g.pairWith).toBeUndefined();
        } else {
          expect(g.room, `${g.id} at +${t}`).not.toBe("pideck");
        }
      }
      const pi = goals.filter((g) => PI.includes(g.station));
      expect(pi).toHaveLength(PI.length);
      expect(new Set(pi.map((g) => g.pos.join(","))).size).toBe(PI.length);
    }
  });

  it("sits a working or waiting Pi station at its Pi deck console while the others stay on the deck", () => {
    const goals = crewGoals(viewsWith("clips", { status: "working", label: "working", count: 1 }), NOW);
    expect(goalOf(goals, "clips")).toMatchObject({ room: "pideck", pos: CONSOLES.clips.pos, pose: "sit", bubble: "Working" });
    for (const key of PI.filter((k) => k !== "clips")) expect(goalOf(goals, key).room).toBe("pideck");
    const down = goalOf(crewGoals(viewsWith("portrait", { status: "waiting", count: 1 }), NOW), "portrait");
    expect(down).toMatchObject({ room: "pideck", pos: CONSOLES.portrait.pos, alert: true });
  });

  it("changes an idle station's activity as time passes", () => {
    const at = (t: number) => crewGoals(stationViews(blankState(), stations), t).map((g) => `${g.id}:${g.pose}`).join();
    const seen = new Set<string>();
    for (let t = 0; t < 1200; t += 20) seen.add(at(NOW + t));
    expect(seen.size).toBeGreaterThan(5);
    expect(at(NOW)).toBe(at(NOW));
  });

  it("takes a working station out of its activity and back to its console", () => {
    const idle = goalOf(crewGoals(stationViews(blankState(), stations), NOW), "social");
    expect(idle.activity).toBeDefined();
    const busy = goalOf(crewGoals(viewsWith("social", { status: "working", label: "command", count: 1 }), NOW), "social");
    expect(busy).toMatchObject({ pose: "sit", pos: CONSOLES.social.pos });
    expect(busy.activity).toBeUndefined();
    expect(busy.pairWith).toBeUndefined();
  });

  it("keeps a coming-soon station as a hologram at its console", () => {
    const g = goalOf(crewGoals(stationViews(blankState(), stations), NOW), "chat-bot");
    expect(g).toMatchObject({
      room: "comms",
      pose: "hologram",
      pos: CONSOLES["chat-bot"].pos,
      bubble: null,
      alert: false,
    });
  });

  it("adds away team figures for extra sessions, up to 6", () => {
    const three = crewGoals(viewsWith("away-team", { status: "working", label: "working", count: 3 }), NOW);
    const extras3 = three.filter((g) => /^away-\d+$/.test(g.id));
    expect(extras3.map((g) => g.id)).toEqual(["away-1", "away-2"]);
    extras3.forEach((g, i) =>
      expect(g).toMatchObject({
        room: "shuttle",
        pose: "sit",
        division: "science",
        bubble: "Working",
        pos: SHUTTLE_SPOTS[i],
        facing: SHUTTLE_FACING,
      }),
    );
    const twenty = crewGoals(viewsWith("away-team", { status: "waiting", count: 20 }), NOW);
    const extras20 = twenty.filter((g) => /^away-\d+$/.test(g.id));
    expect(extras20.map((g) => g.id)).toEqual(["away-1", "away-2", "away-3", "away-4", "away-5", "away-6"]);
    expect(extras20[0].bubble).toBe("Needs you");
  });

  it("skips a station with no console instead of throwing", () => {
    const views = stationViews(blankState(), stations);
    const odd: StationView = { ...views[0], key: "mystery", status: "working", text: "Working", count: 1 };
    expect(() => crewGoals([...views, odd], NOW)).not.toThrow();
    expect(crewGoals([...views, odd], NOW).some((g) => g.id === "mystery")).toBe(false);
    const idle = crewGoals([...views, { ...odd, status: "idle" }], NOW).find((g) => g.id === "mystery");
    expect(idle).toMatchObject({ room: "lounge", pose: "lounge", bubble: null });
    expect(idle?.activity).toBeUndefined();
  });

  it("adds no extras for one session or an idle away team", () => {
    expect(crewGoals(viewsWith("away-team", { status: "working", count: 1 }), NOW).length).toBe(stations.length);
    expect(crewGoals(viewsWith("away-team", { status: "idle", count: 5 }), NOW).length).toBe(stations.length);
  });
});

describe("crewCounts", () => {
  const shipAt = (day: number, h: number, m: number) => Date.UTC(2026, 9, day, h + 5, m, 0) / 1000;

  it("counts stations at work and waiting, and finishes in the current ship hour", () => {
    const state = blankState({ now: shipAt(31, 15, 20) });
    state.stations.social = { ...state.stations.social, status: "working", count: 2 };
    state.stations.listings = { ...state.stations.listings, status: "working", count: 1 };
    state.stations.outreach = { ...state.stations.outreach, status: "waiting", count: 1 };
    state.log = [
      { at: shipAt(31, 15, 0), station: "social", kind: "finished" },
      { at: shipAt(31, 15, 19), station: "listings", kind: "finished" },
      { at: shipAt(31, 14, 59), station: "listings", kind: "finished" },
      { at: shipAt(30, 15, 5), station: "listings", kind: "finished" },
      { at: shipAt(31, 15, 1), station: "social", kind: "start" },
      { at: shipAt(31, 15, 2), station: "outreach", kind: "waiting" },
    ];
    expect(crewCounts(stationViews(state, stations), state.log, state.now)).toEqual({
      atWork: 2,
      waiting: 1,
      finishedThisHour: 2,
    });
  });

  it("ignores coming-soon stations and keys the crew panel does not show", () => {
    const state = blankState();
    state.stations.social = { ...state.stations.social, status: "working", count: 1 };
    state.stations.lookout = { ...state.stations.lookout, status: "working", count: 1 };
    state.stations["chat-bot"] = { ...state.stations["chat-bot"], status: "waiting", count: 1 };
    state.stations["no-such-station"] = { ...state.stations.social, status: "waiting" };
    const views = stationViews(state, stations);
    expect(crewCounts(views, state.log, state.now)).toEqual({ atWork: 1, waiting: 0, finishedThisHour: 0 });
  });

  it("starts over at the top of the hour, over ship midnight too", () => {
    const state = blankState({ now: shipAt(31, 0, 10) });
    state.log = [
      { at: shipAt(30, 23, 55), station: "social", kind: "finished" },
      { at: shipAt(31, 0, 0), station: "social", kind: "finished" },
      { at: shipAt(31, 0, 5), station: "social", kind: "finished" },
    ];
    expect(crewCounts([], state.log, state.now).finishedThisHour).toBe(2);
  });
});

describe("greeting", () => {
  const at = (h: number, m: number) => Date.UTC(2026, 9, 31, h + 5, m, 0) / 1000;

  it("follows the ship hour", () => {
    expect(greeting(at(4, 59))).toBe("Good evening, Captain");
    expect(greeting(at(5, 0))).toBe("Good morning, Captain");
    expect(greeting(at(11, 59))).toBe("Good morning, Captain");
    expect(greeting(at(12, 0))).toBe("Good afternoon, Captain");
    expect(greeting(at(17, 59))).toBe("Good afternoon, Captain");
    expect(greeting(at(18, 0))).toBe("Good evening, Captain");
    expect(greeting(at(0, 0))).toBe("Good evening, Captain");
  });
});
