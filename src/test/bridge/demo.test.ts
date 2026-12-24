import { expect, test } from "vitest";
import { demoState } from "@/bridge/demo";
import { detectReactions } from "@/bridge/reactions";
import { STATIONS } from "@/bridge/stations";
import type { BridgeState } from "@/bridge/types";
import { stationViews } from "@/bridge/view";
import { crewCounts } from "@/bridge/world/crew";

const T = 1_780_000_000;
/** The top of a ship hour (the ship clock is a whole number of hours from UTC). */
const HOUR = T - (T % 3600) + 3600;
/** What the log has to reach back to: the start of the ship hour, and at least one 460 s cycle. */
const logFrom = (now: number) => Math.min(now - (now % 3600), now - 460);
const count = (s: BridgeState, k: string) => Object.values(s.stations).filter((x) => x.status === k).length;

test("the ship is always busy, never frantic", () => {
  for (let t = T; t < T + 3600; t += 3) {
    const s = demoState(t);
    expect(count(s, "working")).toBeGreaterThanOrEqual(9);
    expect(count(s, "working")).toBeLessThanOrEqual(10);
    expect(count(s, "waiting")).toBeLessThanOrEqual(1);
  }
});

test("the same moment always looks the same", () => expect(demoState(T)).toEqual(demoState(T)));

test("hours later the log reaches no further back than it must, in order and in the past", () => {
  for (const now of [T + 8 * 3600, HOUR, HOUR + 30, HOUR + 459, HOUR + 461, HOUR + 3599]) {
    const at = demoState(now).log.map((l) => l.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[at.length - 1]).toBeLessThanOrEqual(now);
    expect(at[0]).toBeGreaterThanOrEqual(logFrom(now));
    // Something happens every few seconds, so the first line sits right at the start.
    expect(at[0]).toBeLessThan(logFrom(now) + 60);
  }
});

test("every finish is celebrated exactly once by a page that polls every 3 seconds", () => {
  // Two full cycles of 460 s: each of the 23 live stations finishes twice.
  const cheers: Record<string, number> = {};
  let prev = demoState(T);
  for (let t = T + 3; t <= T + 920 + 2; t += 3) {
    const next = demoState(t);
    for (const r of detectReactions(prev, next)) cheers[r.station] = (cheers[r.station] ?? 0) + 1;
    prev = next;
  }
  const live = STATIONS.filter((s) => !s.comingSoon).map((s) => s.key);
  expect(cheers).toEqual(Object.fromEntries(live.map((key) => [key, 2])));
});

test("a session starts, asks for the captain where it does, and finishes when the log says so", () => {
  const s = demoState(T);
  for (const line of s.log) {
    const then = demoState(line.at).stations[line.station];
    if (line.kind === "start") expect(then).toMatchObject({ status: "working", lastStart: line.at });
    if (line.kind === "waiting") expect(then.status).toBe("waiting");
    if (line.kind === "finished") expect(then).toMatchObject({ status: "idle", lastEnd: line.at });
  }
  expect(s.log[0].at).toBeLessThan(logFrom(T) + 60);
});

test("only the away team takes three seats, and the ship was just heard from", () => {
  for (let t = T; t < T + 460; t += 3) {
    for (const [key, x] of Object.entries(demoState(t).stations)) {
      if (x.status === "working") expect(x.count).toBe(key === "away-team" ? 3 : 1);
    }
  }
  expect(demoState(T)).toMatchObject({ now: T, pcLastSeen: T, lastSeen: { pc: T, pi: T } });
});

test("someone asks for the captain at least once a minute", () => {
  // Every second of two cycles, so a gap that crosses the end of one is seen too.
  let quiet = 0;
  let longest = 0;
  for (let t = T; t < T + 920; t++) {
    quiet = count(demoState(t), "waiting") ? 0 : quiet + 1;
    longest = Math.max(longest, quiet);
  }
  expect(longest).toBeLessThanOrEqual(60);
});

test("every other station asks, waits 20 seconds after its work and then finishes", () => {
  const log = demoState(T).log;
  const asked = log.filter((l) => l.kind === "waiting");
  expect(asked.length).toBeGreaterThan(0);
  const live = STATIONS.filter((s) => !s.comingSoon).map((s) => s.key);
  for (const line of asked) {
    expect(live.indexOf(line.station) % 2).toBe(1);
    expect(demoState(line.at + 19).stations[line.station].status).toBe("waiting");
    expect(demoState(line.at + 20).stations[line.station]).toMatchObject({ status: "idle", lastEnd: line.at + 20 });
  }
});

const finishedThisHour = (s: BridgeState) => crewCounts(stationViews(s, STATIONS), s.log, s.now).finishedThisHour;

test("finished this hour only climbs, by exactly the finishes, and starts over with the hour", () => {
  // Two ship hours, polled like the page. Finishes are read off each station's lastEnd, not the log.
  let prev = demoState(HOUR - 3);
  let shown = finishedThisHour(prev);
  for (let now = HOUR; now < HOUR + 7200; now += 3) {
    const next = demoState(now);
    const hourStart = now - (now % 3600);
    const finished = Object.entries(next.stations).filter(
      ([key, x]) => x.lastEnd !== prev.stations[key].lastEnd && x.lastEnd! >= hourStart,
    ).length;
    const count = finishedThisHour(next);
    expect(count, `at ${now - HOUR}`).toBe((now === hourStart ? 0 : shown) + finished);
    prev = next;
    shown = count;
  }
  expect(shown).toBeGreaterThan(150);
});

test("every live station's sheet has log lines that agree with its last end", () => {
  const live = STATIONS.filter((s) => !s.comingSoon).map((s) => s.key);
  for (const from of [T, HOUR - 230]) {
    for (let now = from; now < from + 460; now++) {
      const s = demoState(now);
      for (const key of live) {
        const lines = s.log.filter((l) => l.station === key);
        expect(lines.length, `${key} at ${now}`).toBeGreaterThan(0);
        const ends = lines.filter((l) => l.kind === "finished").map((l) => l.at);
        expect(ends[ends.length - 1], `${key} at ${now}`).toBe(s.stations[key].lastEnd);
      }
    }
  }
});

test("the longer log changes no celebration: none on the first state, one per finish across an hour", () => {
  expect(detectReactions(null, demoState(HOUR))).toEqual([]);
  const cheers: Record<string, number> = {};
  let prev = demoState(HOUR - 460);
  for (let now = HOUR - 457; now <= HOUR + 462; now += 3) {
    const next = demoState(now);
    for (const r of detectReactions(prev, next)) cheers[r.station] = (cheers[r.station] ?? 0) + 1;
    prev = next;
  }
  const live = STATIONS.filter((s) => !s.comingSoon).map((s) => s.key);
  expect(cheers).toEqual(Object.fromEntries(live.map((key) => [key, 2])));
});
