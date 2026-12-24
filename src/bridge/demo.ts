import { STATIONS } from "./stations";
import { shipHourStart } from "./timeZone";
import type { BridgeState, LogLine, ServerStation } from "./types";

/*
 * A made-up crew for the public demo. Every station repeats the same cycle, each starting at its
 * own point in it, and the whole state follows from the clock alone: nothing is stored.
 */

/** Seconds in one cycle: a session, maybe a wait for the captain, then rest. */
const CYCLE = 460;
/** Seconds of work in a session. */
const WORK = 184;
/** Seconds a station that asks for the captain waits before it finishes. */
const WAIT = 20;
/** Seconds a working station keeps one label. */
const LABEL_EVERY = 46;
/** The words labelText (view.ts) knows. */
const LABELS = ["thinking", "reading", "editing", "command", "web", "browser", "working", "briefing"];

const LIVE = STATIONS.filter((s) => !s.comingSoon).map((s) => s.key);

/** The ship at `now` (unix seconds). Pure: the same moment always gives the same state. */
export function demoState(now: number): BridgeState {
  const stations: Record<string, ServerStation> = {};
  const events: LogLine[] = [];
  // The log covers this ship hour, and at least one full cycle so that no station is missing.
  const logStart = Math.min(shipHourStart(now), now - CYCLE);

  LIVE.forEach((key, i) => {
    // How far this station is into its cycle.
    const t = (now + ((i * 7) % 23) * 20) % CYCLE;
    const start = now - t;
    const asks = i % 2 === 1;
    const end = asks ? WORK + WAIT : WORK;
    const status = t < WORK ? "working" : t < end ? "waiting" : "idle";
    const lastEnd = start + end - (t < end ? CYCLE : 0);
    const label = status === "working" ? LABELS[(i + Math.floor(t / LABEL_EVERY)) % LABELS.length] : null;

    stations[key] = {
      status,
      label,
      target: label === "briefing" ? LIVE[(i + 1) % LIVE.length] : null,
      count: status === "idle" ? 0 : status === "working" && key === "away-team" ? 3 : 1,
      lastActivity: status === "idle" ? lastEnd : now,
      lastStart: start,
      lastEnd,
    };

    // This cycle and every earlier one with a line inside the log's window.
    for (let from = start; from + end >= logStart; from -= CYCLE) {
      events.push({ at: from, station: key, kind: "start" });
      if (asks) events.push({ at: from + WORK, station: key, kind: "waiting" });
      events.push({ at: from + end, station: key, kind: "finished" });
    }
  });

  const log = events.filter((e) => e.at >= logStart && e.at <= now).sort((a, b) => a.at - b.at);

  return { now, pcLastSeen: now, lastSeen: { pc: now, pi: now }, stations, log };
}
