import { STATIONS } from "../stations";
import { ACTIVITY_SPOTS, type ActivityKind, type ActivitySpot } from "./layout";

export type Slot = { index: number; start: number; end: number };

export type IdlePlan = { spotId: string; kind: ActivityKind; until: number };

/** FNV-1a over the parts, so every device gets the same number for the same input. */
function hash(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const spotById = new Map<string, ActivitySpot>(ACTIVITY_SPOTS.map((s) => [s.id, s]));
const spot = (id: string): ActivitySpot => spotById.get(id) as ActivitySpot;

const mod = (n: number, m: number): number => ((n % m) + m) % m;
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** About how long a station stays on one solo spot, in seconds. */
const SLOT_SECONDS = 44;
/** How far an event may drift past its tick, as a share of the step between events (under 1 keeps them in order). */
const JITTER_SHARE = 0.875;

/*
 * Crew walk a ring of solo spots on staggered clocks. A ring has `count` lanes (one per
 * station, plus unused ones if needed so that `count` and the ring size share no factor).
 * Event e (e = 0, 1, 2 ...) happens at a fixed time and puts lane e mod count on ring place
 * e mod size. Any `count` consecutive events have distinct places and every lane's latest
 * event is among the last `count`, so at any instant all lanes stand on different spots. A
 * lane's next slot is `count` places on, so the ring is laid out to make that step follow its
 * walk. Lanes depend on the roster only, never on who is idle, so a station going to work or
 * coming back never moves anybody on the ring.
 */
type Ring = { name: string; lanes: string[]; count: number; spots: ActivitySpot[]; step: number; jitter: number };

function makeRing(name: string, roster: string[], walk: ActivitySpot[]): Ring {
  const size = walk.length;
  const lanes = roster.slice(0, size - 1);
  let count = Math.max(1, lanes.length);
  while (gcd(count, size) !== 1) count += 1;
  const spots: ActivitySpot[] = [];
  walk.forEach((w, i) => {
    spots[(count * i) % size] = w;
  });
  const step = SLOT_SECONDS / count;
  return { name, lanes, count, spots, step, jitter: step * JITTER_SHARE };
}

const live = STATIONS.filter((s) => !s.comingSoon);

/**
 * The main ship's crew: solo spots in the order a crew member visits them, slot after slot.
 * Replicator is followed by a sofa, and the Engineering spots sit together so the trip there
 * happens once a lap.
 */
const LOUNGE = makeRing(
  "lounge",
  live.filter((s) => s.machine !== "pi").map((s) => s.key),
  [
    "replicator",
    "sofa-a1",
    "window-1",
    "read-1",
    "sofa-c1",
    "window-3",
    "stretch-3",
    "sofa-b2",
    "read-3",
    "window-2",
    "sofa-a2",
    "read-2",
    "sofa-c2",
    "window-4",
    "read-4",
    "sofa-b1",
    "stretch-1",
    "nap-1",
    "stretch-2",
    "nap-2",
  ].map(spot),
);

/** The Pi crew live on another machine and stay on the Pi deck, walking its rest corner. */
const PI = makeRing(
  "pi",
  live.filter((s) => s.machine === "pi").map((s) => s.key),
  ["pi-bench-1", "pi-window", "pi-read", "pi-bench-2", "pi-stretch"].map(spot),
);

const eventTime = (ring: Ring, e: number): number =>
  e * ring.step + ((hash(ring.name, "event", e) % 1000) / 1000) * ring.jitter;

function laneSlot(ring: Ring, lane: number, nowSec: number): Slot {
  const { count } = ring;
  let j = Math.floor((Math.floor(nowSec / ring.step) - lane) / count);
  while (eventTime(ring, count * (j + 1) + lane) <= nowSec) j += 1;
  while (eventTime(ring, count * j + lane) > nowSec) j -= 1;
  return { index: j, start: eventTime(ring, count * j + lane), end: eventTime(ring, count * (j + 1) + lane) };
}

const placeOf = (ring: Ring, lane: number, slot: Slot): ActivitySpot => ring.spots[mod(ring.count * slot.index + lane, ring.spots.length)];

function laneOf(station: string): { ring: Ring; lane: number } {
  for (const ring of [LOUNGE, PI]) {
    const i = ring.lanes.indexOf(station);
    if (i >= 0) return { ring, lane: i };
  }
  return { ring: LOUNGE, lane: hash(station) % LOUNGE.count };
}

/** The slot `station` is in at `nowSec`: about 40 seconds, and every station changes at its own moments. */
export function slotOf(station: string, nowSec: number): Slot {
  const { ring, lane } = laneOf(station);
  return laneSlot(ring, lane, nowSec);
}

/** The chess table and the four chat corners, both seats of each. Only pairs use these. */
const PAIR_UNITS: [ActivitySpot, ActivitySpot][] = [
  [spot("chess-1"), spot("chess-2")],
  [spot("chat-a1"), spot("chat-a2")],
  [spot("chat-b1"), spot("chat-b2")],
  [spot("chat-c1"), spot("chat-c2")],
  [spot("chat-d1"), spot("chat-d2")],
];

/**
 * Each pair spot has its own clock of rounds, about 40 seconds each. The spots take turns
 * through the round, each changing within a window of its own with a few seconds' gap to the
 * next, so pairs form and part at different moments and two spots never change in one poll.
 */
const ROUND_BASE = 40;
const ROUND_TURN = ROUND_BASE / PAIR_UNITS.length;
const ROUND_JITTER = Math.floor(ROUND_TURN / 2);
const roundBoundary = (unit: number, k: number): number =>
  k * ROUND_BASE + unit * ROUND_TURN + (hash("round", unit, k) % ROUND_JITTER);

function roundOf(unit: number, nowSec: number): Slot {
  let k = Math.floor(nowSec / ROUND_BASE);
  if (nowSec < roundBoundary(unit, k)) k -= 1;
  return { index: k, start: roundBoundary(unit, k), end: roundBoundary(unit, k + 1) };
}

/** Share of rounds in which a pair spot with no main pair is opened for any two idle stations. */
const FILL_PERCENT = 20;
/** Share of rounds in which a pair spot seats its main pair at all (when both are idle). */
const MAIN_PERCENT = 60;

/** Each pair spot's own share of the lounge roster, the stations its main pairs come from. */
const SHARES = PAIR_UNITS.map((_, u) => LOUNGE.lanes.filter((_, i) => i % PAIR_UNITS.length === u));

/**
 * Who pairs up at `nowSec`. Each pair spot has a round clock and its own share of the roster:
 * the round picks two of them by hash, and when both are idle they sit down (the main pair), so
 * a station that works or returns mostly changes only its own partner. Only MAIN_PERCENT of
 * rounds seat a main pair at all, so with the whole lounge idle pairs stay a minority (about a
 * third of the crew) instead of filling every pair seat. In some rounds a spot
 * without its main pair is opened to the two idle stations first in a hash order of its own, so
 * any two stations can meet. If a main pair or an earlier spot already seated one of them, the
 * spot stays empty that round rather than look further: its choice depends on who is idle and
 * its own round alone, and a change at one spot reaches another only through such a clash.
 * Pairs cannot be fully stable: two idle stations must be able to pair whoever else is away,
 * which is a decision that depends on who is idle.
 */
function pairUp(idle: string[], nowSec: number): Map<string, { seat: ActivitySpot }> {
  const out = new Map<string, { seat: ActivitySpot }>();
  const here = new Set(idle);
  const rounds = PAIR_UNITS.map((_, u) => roundOf(u, nowSec).index);
  const mains = PAIR_UNITS.map((_, u): [string, string] | undefined => {
    const order = [...SHARES[u]].sort(
      (p, q) => hash("main", u, rounds[u], p) - hash("main", u, rounds[u], q) || (p < q ? -1 : 1),
    );
    if (hash("main-open", u, rounds[u]) % 100 >= MAIN_PERCENT) return undefined;
    return order.length > 1 && here.has(order[0]) && here.has(order[1]) ? [order[0], order[1]] : undefined;
  });
  const taken = new Set(mains.flatMap((m) => m ?? []));
  PAIR_UNITS.forEach((unit, u) => {
    let pair = mains[u];
    if (!pair && hash("open", u, rounds[u]) % 100 < FILL_PERCENT) {
      let best = Infinity;
      for (let i = 0; i < idle.length; i++) {
        for (let j = i + 1; j < idle.length; j++) {
          const h = hash("cand", u, rounds[u], idle[i], idle[j]);
          if (h < best) {
            best = h;
            pair = [idle[i], idle[j]];
          }
        }
      }
      if (pair && (taken.has(pair[0]) || taken.has(pair[1]))) pair = undefined;
      pair?.forEach((s) => taken.add(s));
    }
    if (!pair) return;
    const [a, b] = [...pair].sort();
    out.set(a, { seat: unit[0] });
    out.set(b, { seat: unit[1] });
  });
  return out;
}

/**
 * Off-duty activity for every idle station at `nowSec`, from the stations and the time alone.
 * The main ship's crew share the lounge and Engineering; the Pi crew never leave the Pi deck.
 * Stations the ship has no lane for are left out; callers keep a fallback for them.
 */
export function planIdle(idle: string[], nowSec: number): Record<string, IdlePlan> {
  const plan: Record<string, IdlePlan> = {};
  const unique = [...new Set(idle)].sort();

  const lounge = unique.filter((s) => LOUNGE.lanes.includes(s));
  if (lounge.length > 0) {
    const pairs = lounge.length > 1 ? pairUp(lounge, nowSec) : new Map();
    const nextRound = Math.min(...PAIR_UNITS.map((_, u) => roundOf(u, nowSec).end));
    for (const station of lounge) {
      const sat = pairs.get(station);
      if (sat) {
        plan[station] = { spotId: sat.seat.id, kind: sat.seat.kind, until: nextRound };
        continue;
      }
      const lane = LOUNGE.lanes.indexOf(station);
      const slot = laneSlot(LOUNGE, lane, nowSec);
      const mine = placeOf(LOUNGE, lane, slot);
      plan[station] = { spotId: mine.id, kind: mine.kind, until: lounge.length > 1 ? Math.min(slot.end, nextRound) : slot.end };
    }
  }

  for (const station of unique.filter((s) => PI.lanes.includes(s))) {
    const lane = PI.lanes.indexOf(station);
    const slot = laneSlot(PI, lane, nowSec);
    const mine = placeOf(PI, lane, slot);
    plan[station] = { spotId: mine.id, kind: mine.kind, until: slot.end };
  }
  return plan;
}
