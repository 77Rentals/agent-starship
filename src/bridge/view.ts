import type { BridgeState, LogLine, StationMeta, StationView } from "./types";
import { CONSOLES, ROOM_ORDER, ROOMS, type RoomKey } from "./world/layout";
import { SHIP_TIME_ZONE } from "./timeZone";

export const LABEL_TEXT: Record<string, string> = {
  thinking: "Thinking",
  reading: "Reading files",
  editing: "Editing files",
  command: "Running a command",
  web: "Researching the web",
  browser: "Using the browser",
  working: "Working",
};

/** The one word a bubble shows when its whole line does not fit, for each label (and briefing). */
const LABEL_WORD: Record<string, string> = {
  thinking: "Thinking",
  reading: "Reading",
  editing: "Editing",
  command: "Running",
  web: "Researching",
  browser: "Browsing",
  working: "Working",
  briefing: "Briefing",
};

/** The short form of a working station's line (labelText): the word of the label it came from. */
export function bubbleWord(text: string): string {
  const label = Object.keys(LABEL_TEXT).find((key) => LABEL_TEXT[key] === text);
  return LABEL_WORD[label ?? (text.startsWith(LABEL_WORD.briefing) ? "briefing" : "working")];
}

/** A ship that has been quiet longer than this is treated as at rest. */
const OFFLINE_AFTER_SECONDS = 600;

const nameOf = (key: string | null, stations: StationMeta[]): string =>
  stations.find((s) => s.key === key)?.name ?? key ?? "";

/** The words for what a working station is doing (the label words are the keys of LABEL_TEXT). */
export function labelText(
  label: string | null,
  target: string | null,
  stations: StationMeta[],
): string {
  if (label === "briefing") {
    const who = target ? nameOf(target, stations) : "";
    return who ? `Briefing ${who}` : "Briefing";
  }
  return (label && LABEL_TEXT[label]) || "Working";
}

export function stationViews(state: BridgeState, stations: StationMeta[]): StationView[] {
  return stations.map((meta) => {
    const s = state.stations[meta.key];
    const comingSoon = meta.comingSoon === true;
    const status = comingSoon ? "soon" : (s?.status ?? "idle");
    let text: string;
    if (status === "soon") text = "Coming soon";
    else if (status === "waiting") text = "Needs you";
    else if (status === "working") text = labelText(s?.label ?? null, s?.target ?? null, stations);
    else text = "At rest";
    const view: StationView = {
      key: meta.key,
      name: meta.name,
      division: meta.division,
      comingSoon,
      status,
      text,
      count: s?.count ?? 0,
    };
    if (typeof s?.lastStart === "number") view.lastStart = s.lastStart;
    if (typeof s?.lastEnd === "number") view.lastEnd = s.lastEnd;
    return view;
  });
}

/** When the main ship was last heard from (lastSeen.pc, or the older pcLastSeen), null when never. */
export const pcSeen = (state: BridgeState): number | null =>
  state.lastSeen?.pc ?? state.pcLastSeen ?? null;

export function isOffline(state: BridgeState): boolean {
  const seen = pcSeen(state);
  return seen === null || state.now - seen > OFFLINE_AFTER_SECONDS;
}

/** True when the server deck has been heard from in the last 10 minutes. */
export function piOnline(state: BridgeState): boolean {
  const seen = state.lastSeen?.pi ?? null;
  return seen !== null && state.now - seen <= OFFLINE_AFTER_SECONDS;
}

export type PiChip = { state: "online" | "seen" | "never"; text: string };

/** The top bar's server indicator: online, its last contact (ship time, HH:MM), or never heard from. */
export function piChip(state: BridgeState): PiChip {
  const seen = state.lastSeen?.pi ?? null;
  if (seen === null) return { state: "never", text: "Server not connected yet" };
  if (piOnline(state)) return { state: "online", text: "Server online" };
  return { state: "seen", text: `Server last contact ${shipTime(seen)}` };
}

export type CrewGroup = { room: RoomKey | null; title: string; accent: string; stations: StationView[] };

/**
 * The stations grouped by the room their console is in (station order kept within a room),
 * rooms in ROOM_ORDER, empty rooms left out. A station without a console goes in a last
 * "Crew" group.
 */
export function crewGroups(views: StationView[]): CrewGroup[] {
  const groups: CrewGroup[] = ROOM_ORDER.map((key) => {
    const room = ROOMS.find((r) => r.key === key) as (typeof ROOMS)[number];
    return { room: key, title: room.name, accent: room.accent, stations: [] };
  });
  const rest: CrewGroup = { room: null, title: "Crew", accent: "#E6ECFF", stations: [] };
  for (const v of views) {
    const room = CONSOLES[v.key]?.room;
    (groups.find((g) => g.room === room) ?? rest).stations.push(v);
  }
  return [...groups, rest].filter((g) => g.stations.length > 0);
}

const shipFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: SHIP_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** HH:MM on the ship clock for a unix-seconds instant. */
export function shipTime(unix: number): string {
  return shipFormat.format(new Date(unix * 1000));
}

const KIND_TEXT: Record<LogLine["kind"], string> = {
  start: "started",
  waiting: "needs you",
  finished: "finished",
};

/** One activity log line, e.g. "14:02 Pricing, north started". */
export function logText(line: LogLine, stations: StationMeta[]): string {
  return `${shipTime(line.at)} ${nameOf(line.station, stations)} ${KIND_TEXT[line.kind] ?? ""}`.trim();
}

/** DOM id of a station's button, so focus can return to it when its sheet closes. */
export const stationButtonId = (key: string): string => `station-${key}`;
