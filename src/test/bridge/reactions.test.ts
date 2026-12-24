import { describe, expect, it } from "vitest";
import { detectReactions } from "@/bridge/reactions";
import type { BridgeState, LogLine, ServerStatus } from "@/bridge/types";

const NOW = 1793455320;

function station(status: ServerStatus) {
  return { status, label: null, target: null, count: status === "idle" ? 0 : 1, lastActivity: null, lastStart: null, lastEnd: null };
}

function state(statuses: Record<string, ServerStatus>, now = NOW, log: LogLine[] = []): BridgeState {
  return {
    now,
    pcLastSeen: now,
    stations: Object.fromEntries(Object.entries(statuses).map(([k, s]) => [k, station(s)])),
    log,
  };
}

/** The next poll, with a "finished" line logged for each listed station since NOW. */
function done(statuses: Record<string, ServerStatus>, finished: string[], now = NOW + 3): BridgeState {
  return state(
    statuses,
    now,
    finished.map((k) => ({ at: now - 1, station: k, kind: "finished" as const })),
  );
}

describe("detectReactions", () => {
  it("reports nothing on first load, whatever the stations are doing", () => {
    expect(detectReactions(null, state({ captain: "idle", social: "working", listings: "waiting" }))).toEqual([]);
  });

  it("reports a station that goes from working to idle", () => {
    const prev = state({ captain: "working", social: "idle" });
    const next = done({ captain: "idle", social: "idle" }, ["captain"]);
    expect(detectReactions(prev, next)).toEqual([{ station: "captain", kind: "complete" }]);
  });

  it("reports a station that goes from waiting to idle", () => {
    expect(detectReactions(state({ social: "waiting" }), done({ social: "idle" }, ["social"]))).toEqual([
      { station: "social", kind: "complete" },
    ]);
  });

  it("counts a station that drops out of the reply as idle", () => {
    expect(detectReactions(state({ listings: "working" }), done({}, ["listings"]))).toEqual([
      { station: "listings", kind: "complete" },
    ]);
  });

  it("reports several stations finishing in the same poll, in station order", () => {
    const prev = state({ social: "working", captain: "waiting", listings: "working" });
    const next = done({ social: "idle", captain: "idle", listings: "working" }, ["social", "captain"]);
    expect(detectReactions(prev, next).map((r) => r.station)).toEqual(["captain", "social"]);
  });

  it("fires once per transition: repeated identical polls report nothing", () => {
    const working = state({ captain: "working" });
    const finished = done({ captain: "idle" }, ["captain"]);
    expect(detectReactions(working, finished)).toHaveLength(1);
    expect(detectReactions(finished, { ...finished, now: NOW + 6 })).toEqual([]);
    expect(detectReactions(finished, finished)).toEqual([]);
  });

  it("does not react to starting work, asking for input, or going back to work", () => {
    expect(detectReactions(state({ captain: "idle" }), state({ captain: "working" }))).toEqual([]);
    expect(detectReactions(state({ captain: "working" }), state({ captain: "waiting" }))).toEqual([]);
    expect(detectReactions(state({ captain: "waiting" }), state({ captain: "working" }))).toEqual([]);
  });

  it("ignores coming-soon stations and stations the page does not know", () => {
    const prev = state({ lookout: "working", "chat-bot": "waiting", "no-such-station": "working" });
    const next = done({ lookout: "idle", "chat-bot": "idle", "no-such-station": "idle" }, [
      "lookout",
      "chat-bot",
      "no-such-station",
    ]);
    expect(detectReactions(prev, next)).toEqual([]);
  });

  it("across an error gap compares against the last good state", () => {
    // The App keeps the last good state through failed polls,
    // so the next good state is compared with it.
    const lastGood = state({ captain: "working", social: "working" });
    const afterGap = state({ captain: "idle", social: "working" }, NOW + 60, [
      { at: NOW + 20, station: "captain", kind: "finished" },
    ]);
    expect(detectReactions(lastGood, afterGap)).toEqual([{ station: "captain", kind: "complete" }]);
  });

  it("ignores a session the server dropped after going quiet: idle with no finished line", () => {
    // The server forgets sessions silent for 15 minutes and logs nothing.
    expect(detectReactions(state({ captain: "working" }), state({ captain: "idle" }, NOW + 3))).toEqual([]);
    expect(detectReactions(state({ listings: "waiting" }), state({}, NOW + 3))).toEqual([]);
  });

  it("ignores finished lines from before the previous poll and from other stations", () => {
    const prev = state({ captain: "working", social: "working" });
    const next = state({ captain: "idle", social: "idle" }, NOW + 3, [
      { at: NOW - 1, station: "captain", kind: "finished" },
      { at: NOW + 1, station: "listings", kind: "finished" },
      { at: NOW + 2, station: "social", kind: "start" },
    ]);
    expect(detectReactions(prev, next)).toEqual([]);
  });

  it("counts a finished line logged in the same second as the previous poll", () => {
    const next = state({ captain: "idle" }, NOW + 3, [{ at: NOW, station: "captain", kind: "finished" }]);
    expect(detectReactions(state({ captain: "working" }), next)).toEqual([{ station: "captain", kind: "complete" }]);
  });
});
