import { STATIONS } from "./stations";
import type { BridgeState, StationMeta } from "./types";
import { stationViews } from "./view";

export type Reaction = { station: string; kind: "complete" };

/**
 * What changed between two good polls that the ship should react to: a station that was
 * working or waiting, is now idle, and has a "finished" log line since the previous poll.
 * The line matters: the server also drops a session that went quiet for 15 minutes, which
 * turns the station idle without logging anything, and that is no mission complete.
 * Nothing on first load (prev is null), so opening the page never replays old work. Pass the
 * last good state as prev, so a failed poll in between does not hide a finish.
 */
export function detectReactions(
  prev: BridgeState | null,
  next: BridgeState,
  stations: StationMeta[] = STATIONS,
): Reaction[] {
  if (!prev || prev === next) return [];
  const before = new Map(stationViews(prev, stations).map((v) => [v.key, v.status]));
  const finished = new Set(next.log.filter((l) => l.kind === "finished" && l.at >= prev.now).map((l) => l.station));
  const out: Reaction[] = [];
  for (const v of stationViews(next, stations)) {
    const was = before.get(v.key);
    if (v.status === "idle" && (was === "working" || was === "waiting") && finished.has(v.key)) {
      out.push({ station: v.key, kind: "complete" });
    }
  }
  return out;
}
