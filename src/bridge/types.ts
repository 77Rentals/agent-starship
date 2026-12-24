/** One entry of stations.json. */
export type StationMeta = {
  key: string;
  name: string;
  division: string;
  /** Set on the stations of the server deck, which has a chip of its own in the top bar. */
  machine?: "pi";
  comingSoon?: boolean;
};

export type ServerStatus = "working" | "waiting" | "idle";

/** One station's state. All times are unix seconds. */
export type ServerStation = {
  status: ServerStatus;
  label: string | null;
  target: string | null;
  count: number;
  lastActivity: number | null;
  lastStart: number | null;
  lastEnd: number | null;
};

export type LogKind = "start" | "waiting" | "finished";

export type LogLine = { at: number; station: string; kind: LogKind };

/** The whole ship at one moment. */
export type BridgeState = {
  now: number;
  /** Kept for readers that predate sources: the same as lastSeen.pc. */
  pcLastSeen: number | null;
  lastSeen?: { pc: number | null; pi: number | null };
  stations: Record<string, ServerStation>;
  log: LogLine[];
};

export type StationStatus = ServerStatus | "soon";

/** What the page draws for one station. */
export type StationView = {
  key: string;
  name: string;
  division: string;
  comingSoon: boolean;
  status: StationStatus;
  text: string;
  count: number;
  lastStart?: number;
  lastEnd?: number;
};
