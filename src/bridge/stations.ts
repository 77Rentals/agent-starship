import stationsJson from "./stations.json";
import type { StationMeta } from "./types";

/** The stations as the page needs them. */
export const STATIONS: StationMeta[] = (stationsJson as StationMeta[]).map(
  ({ key, name, division, machine, comingSoon }) => ({ key, name, division, machine, comingSoon }),
);
