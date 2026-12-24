import { describe, it, expect } from "vitest";
import { STATIONS } from "@/bridge/stations";
import { planIdle, slotOf } from "@/bridge/world/activities";
import { ACTIVITY_SPOTS, type ActivityKind } from "@/bridge/world/layout";

/** Stations whose idle crew spend their time in the lounge (and Engineering): everyone live but the Pi crew. */
const LIVE = STATIONS.filter((s) => !s.comingSoon && s.machine !== "pi").map((s) => s.key);
const PI = STATIONS.filter((s) => !s.comingSoon && s.machine === "pi").map((s) => s.key);
const ALL = [...LIVE, ...PI];
const PAIRED: ActivityKind[] = ["chess", "chat"];
const spot = (id: string) => ACTIVITY_SPOTS.find((a) => a.id === id)!;
const T0 = 1793455320;
const HOUR = 3600;

/** `n` live stations, starting at `shift` around the roster, so samples differ in who is idle. */
const group = (n: number, shift = 0): string[] => Array.from({ length: n }, (_, i) => LIVE[(i + shift) % LIVE.length]);

const pairedKind = (k: ActivityKind): boolean => PAIRED.includes(k);

describe("slotOf", () => {
  it("knows the full roster: 19 lounge crew and 4 Pi crew", () => {
    expect(LIVE).toHaveLength(19);
    expect(PI).toEqual(["home-server", "ai-scout", "clips", "portrait"]);
  });

  it("lasts 20 to 60 seconds and follows on without gaps", () => {
    for (const key of ALL) {
      let slot = slotOf(key, T0);
      for (let n = 0; n < 200; n++) {
        expect(slot.end - slot.start).toBeGreaterThanOrEqual(20);
        expect(slot.end - slot.start).toBeLessThanOrEqual(60);
        const next = slotOf(key, slot.end);
        expect(next.start).toBe(slot.end);
        expect(next.index).toBe(slot.index + 1);
        slot = next;
      }
    }
  });

  it("holds the same slot for every second inside it", () => {
    const slot = slotOf("social", T0);
    expect(slot.start).toBeLessThanOrEqual(T0);
    expect(slot.end).toBeGreaterThan(T0);
    expect(slotOf("social", slot.start)).toEqual(slot);
    expect(slotOf("social", slot.end - 0.01)).toEqual(slot);
  });

  it("staggers stations so they change at different moments", () => {
    const ends = ALL.map((k) => slotOf(k, T0).end).sort((a, b) => a - b);
    expect(new Set(ends).size).toBe(ALL.length);
    const gaps = ends.slice(1).map((e, i) => e - ends[i]);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
  });
});

describe("planIdle: booking", () => {
  it("never books a spot twice and places every idle station, over simulated time", () => {
    for (const n of [1, 2, 3, 5, 8, 11, 15, 19]) {
      for (const shift of [0, 4, 7]) {
        const idle = group(n, shift);
        for (let t = 0; t < 1800; t += 7) {
          const plan = planIdle(idle, T0 + t);
          expect(Object.keys(plan).sort()).toEqual([...idle].sort());
          const ids = Object.values(plan).map((p) => p.spotId);
          expect(new Set(ids).size, `n=${n} at +${t}`).toBe(ids.length);
          for (const p of Object.values(plan)) {
            expect(p.kind).toBe(spot(p.spotId).kind);
            expect(p.until).toBeGreaterThan(T0 + t);
            expect(p.until - (T0 + t)).toBeLessThanOrEqual(60);
          }
        }
      }
    }
  }, 20000);

  it("seats chess and chat only as whole pairs of two idle stations", () => {
    for (const n of [2, 3, 4, 7, 11, 19]) {
      for (let t = 0; t < 1800; t += 5) {
        const plan = planIdle(group(n, n), T0 + t);
        const at = new Map(Object.entries(plan).map(([st, p]) => [p.spotId, st]));
        for (const [st, p] of Object.entries(plan)) {
          if (!pairedKind(p.kind)) continue;
          const other = at.get(spot(p.spotId).pair!);
          expect(other, `${st} at ${p.spotId} has no partner`).toBeDefined();
          expect(other).not.toBe(st);
          expect(plan[other!].until).toBe(p.until);
        }
      }
    }
  });

  it("never gives a lone idle station a paired activity", () => {
    for (const k of LIVE) {
      for (let t = 0; t < 1800; t += 13) {
        expect(pairedKind(planIdle([k], T0 + t)[k].kind), `${k} at +${t}`).toBe(false);
      }
    }
  });

  it("seats all 19 lounge crew and the 4 Pi crew at once without double booking", () => {
    const idle = [...LIVE, ...PI];
    for (let t = 0; t < HOUR; t += 4) {
      const plan = planIdle(idle, T0 + t);
      expect(Object.keys(plan).sort()).toEqual([...idle].sort());
      const ids = Object.values(plan).map((p) => p.spotId);
      expect(new Set(ids).size, `at +${t}`).toBe(ids.length);
    }
  });

  it("gives the same plan for the same inputs in any order", () => {
    const idle = [...group(11), ...PI];
    const first = planIdle(idle, T0);
    expect(planIdle(idle, T0)).toEqual(first);
    expect(planIdle([...idle].reverse(), T0)).toEqual(first);
    expect(planIdle([...idle, ...idle], T0)).toEqual(first);
  });

  it("returns an empty plan for nobody, and skips stations the ship has no lane for", () => {
    expect(planIdle([], T0)).toEqual({});
    expect(planIdle(["chat-bot", "mystery"], T0)).toEqual({});
    expect(Object.keys(planIdle(["social", "mystery"], T0))).toEqual(["social"]);
  });
});

describe("planIdle: time", () => {
  it("holds each station's spot until its `until`, across 3 second polls", () => {
    const idle = group(11);
    let held = 0;
    for (let t = 0; t < 1200; t += 3) {
      const now = planIdle(idle, T0 + t);
      const next = planIdle(idle, T0 + t + 3);
      for (const s of idle) {
        if (now[s].until > T0 + t + 3) {
          expect(next[s].spotId, `${s} at +${t}`).toBe(now[s].spotId);
          held++;
        }
      }
    }
    expect(held).toBeGreaterThan(1000);
  });

  it("changes across slots and staggers the changes", () => {
    // The sample starts at T0 + 1800 on purpose: the limit of 7 was never a guarantee. With the
    // whole roster idle it holds in about 95% of half-hour windows, and this is one of them.
    for (const idle of [group(11), [...LIVE, ...PI]]) {
      const distinct = new Set<string>();
      let busiest = 0;
      let prev = planIdle(idle, T0 + 1800);
      for (let t = 1803; t < 3600; t += 3) {
        const now = planIdle(idle, T0 + t);
        distinct.add(JSON.stringify(now));
        busiest = Math.max(busiest, idle.filter((s) => now[s].spotId !== prev[s].spotId).length);
        prev = now;
      }
      expect(distinct.size).toBeGreaterThan(100);
      expect(busiest, `${idle.length} idle`).toBeLessThanOrEqual(7);
    }
  });

  it("follows the replicator with a sofa or reading in the next slot", () => {
    let seen = 0;
    for (const k of LIVE) {
      for (let t = 0; t < 2 * HOUR; t += 5) {
        const now = planIdle([k], T0 + t)[k];
        if (now.kind !== "replicator") continue;
        seen++;
        const next = planIdle([k], now.until)[k];
        expect(["sofa", "reading"], `${k} at +${t}`).toContain(next.kind);
      }
    }
    expect(seen).toBeGreaterThan(50);
  });
});

describe("planIdle: variety", () => {
  it("shows every station at least 6 of the 8 activity kinds in any hour with 4 or more idle", () => {
    for (const n of [4, 6, 11, 19]) {
      for (const shift of [0, 5]) {
        for (const start of [0, 2400, 5000]) {
          const idle = group(n, shift);
          const seen: Record<string, Set<ActivityKind>> = {};
          for (let t = 0; t < HOUR; t += 5) {
            for (const [s, p] of Object.entries(planIdle(idle, T0 + start + t))) (seen[s] ??= new Set()).add(p.kind);
          }
          for (const s of idle) expect(seen[s].size, `${s} with ${n} idle from +${start}`).toBeGreaterThanOrEqual(6);
        }
      }
    }
  });

  it("uses every kind of activity", () => {
    const kinds = new Set<ActivityKind>();
    for (let t = 0; t < HOUR; t += 15) for (const p of Object.values(planIdle(group(11), T0 + t))) kinds.add(p.kind);
    expect([...kinds].sort()).toEqual(["chat", "chess", "nap", "reading", "replicator", "sofa", "stretch", "window"]);
  });
});

describe("planIdle: pairs", () => {
  /** Share of sampled moments with at least one pair seated. */
  const pairTime = (idle: string[], seconds: number, step = 10): number => {
    let hits = 0;
    let all = 0;
    for (let t = 0; t < seconds; t += step) {
      if (Object.values(planIdle(idle, T0 + t)).some((p) => pairedKind(p.kind))) hits++;
      all++;
    }
    return hits / all;
  };

  it("pairs any two idle stations at least 30% of the time", () => {
    for (let i = 0; i < LIVE.length; i++) {
      for (let j = i + 1; j < LIVE.length; j++) {
        expect(pairTime([LIVE[i], LIVE[j]], 3 * HOUR, 20), `${LIVE[i]} and ${LIVE[j]}`).toBeGreaterThanOrEqual(0.3);
      }
    }
  }, 20000);

  it("keeps pairs a minority of the full lounge's activity over an hour", () => {
    for (const start of [0, 5000, 20000]) {
      let paired = 0;
      let all = 0;
      for (let t = 0; t < HOUR; t += 5) {
        for (const p of Object.values(planIdle(LIVE, T0 + start + t))) {
          all++;
          if (pairedKind(p.kind)) paired++;
        }
      }
      expect(paired / all, `from +${start}`).toBeLessThan(0.4);
    }
  });

  it("seats a pair at least 50% of the time with 4 idle", () => {
    for (let shift = 0; shift < LIVE.length; shift++) {
      expect(pairTime(group(4, shift), 2 * HOUR, 20), `shift ${shift}`).toBeGreaterThanOrEqual(0.5);
    }
  });

  it("seats a pair at least 70% of the time with 6 or more idle", () => {
    for (const n of [6, 7, 9, 11, 15, 19]) {
      for (let shift = 0; shift < LIVE.length; shift += 2) {
        expect(pairTime(group(n, shift), 2 * HOUR, 20), `${n} idle, shift ${shift}`).toBeGreaterThanOrEqual(0.7);
      }
    }
  });
});

describe("planIdle: when one station goes to work or comes back", () => {
  it("never moves a station that stays on its own spot, and moves at most one other on average, and only through pair seats", () => {
    for (const n of [5, 8, 11, 15, 19]) {
      const idle = group(n, 2);
      let removals = 0;
      let moved = 0;
      let heavy = 0;
      for (let t = 0; t < 1800; t += 6) {
        const base = planIdle(idle, T0 + t);
        for (const gone of idle) {
          const after = planIdle(idle.filter((s) => s !== gone), T0 + t);
          const changed = idle.filter((s) => s !== gone && after[s].spotId !== base[s].spotId);
          // only pair seats move: a station walking its solo ring is never touched
          for (const s of changed) expect(pairedKind(base[s].kind) || pairedKind(after[s].kind), `${s} without ${gone}`).toBe(true);
          moved += changed.length;
          if (changed.length > 1) heavy++;
          removals++;
        }
      }
      expect(moved / removals, `n=${n}`).toBeLessThanOrEqual(1);
      expect(heavy / removals, `n=${n}`).toBeLessThanOrEqual(0.25);
    }
  });

  it("moves an existing station on a station's return only to seat it in a new pair", () => {
    for (const n of [4, 8, 10, 15, 18]) {
      const idle = group(n, 3);
      const extra = LIVE.find((s) => !idle.includes(s))!;
      for (let t = 0; t < 1800; t += 6) {
        const base = planIdle(idle, T0 + t);
        const after = planIdle([...idle, extra], T0 + t);
        for (const s of idle) {
          if (after[s].spotId !== base[s].spotId) expect(pairedKind(after[s].kind) || pairedKind(base[s].kind), s).toBe(true);
        }
      }
    }
  });
});

describe("planIdle: the Pi crew", () => {
  const piSpots = new Set(ACTIVITY_SPOTS.filter((a) => a.room === "pideck").map((a) => a.id));

  it("keeps idle Pi crew on Pi deck rest spots, one each, whoever else is idle", () => {
    for (const others of [[], group(5), group(19)]) {
      for (let n = 1; n <= PI.length; n++) {
        const pi = PI.slice(PI.length - n);
        for (let t = 0; t < 1800; t += 9) {
          const plan = planIdle([...others, ...pi], T0 + t);
          const mine = pi.map((s) => plan[s]);
          for (const p of mine) {
            expect(piSpots.has(p.spotId), p.spotId).toBe(true);
            expect(spot(p.spotId).pair).toBeUndefined();
          }
          expect(new Set(mine.map((p) => p.spotId)).size).toBe(n);
          for (const s of others) expect(piSpots.has(plan[s].spotId), s).toBe(false);
        }
      }
    }
  });

  it("never moves a Pi crew member when lounge crew come or go, nor when another Pi station works", () => {
    for (let t = 0; t < 1800; t += 11) {
      const alone = planIdle(PI, T0 + t);
      const crowded = planIdle([...PI, ...LIVE], T0 + t);
      const fewer = planIdle(PI.slice(1), T0 + t);
      for (const s of PI) expect(crowded[s]).toEqual(alone[s]);
      for (const s of PI.slice(1)) expect(fewer[s]).toEqual(alone[s]);
    }
  });

  it("holds a Pi spot through its slot and walks the whole rest corner within an hour", () => {
    for (const s of PI) {
      const seen = new Set<string>();
      for (let t = 0; t < HOUR; t += 3) {
        const now = planIdle([s], T0 + t)[s];
        seen.add(now.spotId);
        if (now.until > T0 + t + 3) expect(planIdle([s], T0 + t + 3)[s].spotId).toBe(now.spotId);
      }
      expect(seen).toEqual(piSpots);
    }
  });
});
