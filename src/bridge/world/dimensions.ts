import { ROOMS } from "./layout";

/** Crew and their furniture are drawn a little larger than life so they read from far away. */
export const TOY_SCALE = 1.2;

/** The box the rooms cover, in metres. */
export const ROOM_EXTENT = {
  minX: Math.min(...ROOMS.map((r) => r.x)),
  maxX: Math.max(...ROOMS.map((r) => r.x + r.w)),
  minZ: Math.min(...ROOMS.map((r) => r.z)),
  maxZ: Math.max(...ROOMS.map((r) => r.z + r.d)),
};

/** The whole ship, hull and engines included, for fitting the camera. */
export const SHIP_BOUNDS = {
  minX: ROOM_EXTENT.minX - 3.2,
  maxX: ROOM_EXTENT.maxX + 1.4,
  minZ: ROOM_EXTENT.minZ - 0.6,
  maxZ: ROOM_EXTENT.maxZ + 0.6,
};
