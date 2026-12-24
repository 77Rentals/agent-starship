import { STATIONS } from "../stations";
import type { LogLine, StationView } from "../types";
import { SHIP_TIME_ZONE, shipHourStart } from "../timeZone";
import { planIdle } from "./activities";
import {
  ACTIVITY_SPOTS,
  CONSOLES,
  LOUNGE_SPOTS,
  SHUTTLE_FACING,
  SHUTTLE_SPOTS,
  type ActivityKind,
  type RoomKey,
  type Vec,
} from "./layout";

/**
 * Where a crew figure should be and what it shows. A field added here must also be compared in
 * sameGoal (sameGoal.ts), or figures will not re-render when only that field changes; the
 * sameGoal tests fail to compile until the new field is listed there.
 */
export type CrewGoal = {
  id: string;
  station: string;
  division: string;
  room: RoomKey;
  pos: Vec;
  facing: number;
  pose: "sit" | "lounge" | "hologram" | ActivityKind;
  bubble: string | null;
  alert: boolean;
  /** The off-duty activity of an idle station. */
  activity?: ActivityKind;
  /** The station sharing a chess or chat spot pair with this one. */
  pairWith?: string;
};

/** The most figures the shuttle bay shows for the away team. */
const AWAY_TEAM_MAX = 7;

export function crewGoals(views: StationView[], nowSec: number): CrewGoal[] {
  const goals: CrewGoal[] = [];
  const plan = planIdle(
    views.filter((v) => v.status === "idle").map((v) => v.key),
    nowSec,
  );
  const stationAt = new Map(Object.entries(plan).map(([station, p]) => [p.spotId, station]));
  views.forEach((v, viewIndex) => {
    const desk = CONSOLES[v.key];
    if (!desk && v.status !== "idle") return;
    const base = { id: v.key, station: v.key, division: v.division };
    if (v.status === "working" || v.status === "waiting") {
      goals.push({
        ...base,
        room: desk.room,
        pos: desk.pos,
        facing: desk.facing,
        pose: "sit",
        bubble: v.text,
        alert: v.status === "waiting",
      });
      if (v.key === "away-team" && v.count > 1) {
        const extras = Math.min(v.count, AWAY_TEAM_MAX) - 1;
        for (let n = 1; n <= extras; n++) {
          goals.push({
            id: `away-${n}`,
            station: v.key,
            division: "science",
            room: "shuttle",
            pos: SHUTTLE_SPOTS[n - 1],
            facing: SHUTTLE_FACING,
            pose: "sit",
            bubble: v.text,
            alert: false,
          });
        }
      }
    } else if (v.status === "idle") {
      const mine = plan[v.key];
      const spot = mine ? ACTIVITY_SPOTS.find((a) => a.id === mine.spotId) : undefined;
      if (mine && spot) {
        const partner = spot.pair ? stationAt.get(spot.pair) : undefined;
        goals.push({
          ...base,
          room: spot.room,
          pos: spot.pos,
          facing: spot.facing,
          pose: mine.kind,
          bubble: null,
          alert: false,
          activity: mine.kind,
          ...(partner ? { pairWith: partner } : {}),
        });
        return;
      }
      const found = STATIONS.findIndex((s) => s.key === v.key);
      const i = found >= 0 ? found : viewIndex;
      goals.push({
        ...base,
        room: "lounge",
        pos: LOUNGE_SPOTS[i % LOUNGE_SPOTS.length],
        facing: Math.PI,
        pose: "lounge",
        bubble: null,
        alert: false,
      });
    } else {
      goals.push({
        ...base,
        room: desk.room,
        pos: desk.pos,
        facing: desk.facing,
        pose: "hologram",
        bubble: null,
        alert: false,
      });
    }
  });
  return goals;
}

const shipHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: SHIP_TIME_ZONE,
  hour: "2-digit",
  hourCycle: "h23",
});

/**
 * Stations at work and waiting right now (from the same views the crew panel shows), and log
 * lines that finished in the current ship hour.
 */
export function crewCounts(
  views: StationView[],
  log: LogLine[],
  now: number,
): { atWork: number; waiting: number; finishedThisHour: number } {
  const hourStart = shipHourStart(now);
  return {
    atWork: views.filter((v) => v.status === "working").length,
    waiting: views.filter((v) => v.status === "waiting").length,
    finishedThisHour: log.filter((l) => l.kind === "finished" && l.at >= hourStart).length,
  };
}

export function greeting(nowUnix: number): string {
  const hour = Number(shipHour.format(new Date(nowUnix * 1000)));
  if (hour >= 5 && hour < 12) return "Good morning, Captain";
  if (hour >= 12 && hour < 18) return "Good afternoon, Captain";
  return "Good evening, Captain";
}
