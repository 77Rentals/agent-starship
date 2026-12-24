/** The ship's clock: UTC-5 all year. The sign in "Etc/GMT" ids is reversed. */
export const SHIP_TIME_ZONE = "Etc/GMT+5";

/** When the ship hour of `now` (unix seconds) began. The ship is a whole number of hours from UTC. */
export const shipHourStart = (now: number): number => now - (now % 3600);
