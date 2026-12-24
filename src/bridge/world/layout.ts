/*
 * Floor plan, seen from above (x runs left to right, z runs down the page, metres).
 *
 *              Server deck   ops (red)       Ops center (8 consoles)          bridge
 *   comms      x -14..-9     x -8..1.5       x 2.5..19.5                      x 20..25
 *   x -19.5..-15  z -9..-1   z -9..-1        z -9..-1                         z -4..4
 *   z -2.5..2.5
 *   corridor  ==========================================================================  (one spine, z = 0)
 *                x -14..-9.5  science (blue)   shuttle bay    crew lounge
 *                engineering  x -8..1.5        x 2.5..8.5     x 9.5..19.5
 *                z 1..8       z 1..9           z 1..9         z 1..9
 *
 * One straight corridor runs along x from -15 to 20 at z = 0 and is 2 m wide
 * (z from -1 to 1). The comms room closes the west end, the bridge closes the
 * east end. North of the corridor sit the server deck (its own crew and
 * their rest corner), Operations and the Ops center; south of it Engineering,
 * the science lab, the shuttle bay and the crew lounge. Every door sits on the
 * room edge that faces the corridor, and crew walk door to corridor point.
 *
 * Facing angles are yaw in radians: 0 looks toward +z, PI/2 toward +x.
 */

export type Vec = [number, number];

/** Half the corridor width: the walkable band is z in [-1, 1] along the spine. */
export const CORRIDOR_HALF_WIDTH = 1;

export type RoomKey = "bridge" | "ops" | "science" | "shuttle" | "comms" | "lounge" | "engineering" | "opscenter" | "pideck";

export type Room = {
  key: RoomKey;
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  door: Vec;
  accent: string;
};

export const ROOMS: Room[] = [
  { key: "bridge", name: "Bridge", x: 20, z: -4, w: 5, d: 8, door: [20, 0], accent: "#E8B54A" },
  { key: "ops", name: "Operations", x: -8, z: -9, w: 9.5, d: 8, door: [-4, -1], accent: "#D9534F" },
  { key: "science", name: "Science lab", x: -8, z: 1, w: 9.5, d: 8, door: [-3, 1], accent: "#4FA3E0" },
  { key: "shuttle", name: "Shuttle bay", x: 2.5, z: 1, w: 6, d: 8, door: [4.8, 1], accent: "#8A7FD6" },
  { key: "comms", name: "Comms", x: -19.5, z: -2.5, w: 4.5, d: 5, door: [-15, 0], accent: "#7C8794" },
  { key: "engineering", name: "Engineering", x: -14, z: 1, w: 4.5, d: 7, door: [-11.75, 1], accent: "#3FC1C9" },
  { key: "lounge", name: "Crew lounge", x: 9.5, z: 1, w: 10, d: 8, door: [14.8, 1], accent: "#4CB89A" },
  { key: "opscenter", name: "Ops center", x: 2.5, z: -9, w: 17, d: 8, door: [11, -1], accent: "#F08A4B" },
  { key: "pideck", name: "Server deck", x: -14, z: -9, w: 5, d: 8, door: [-10.4, -1], accent: "#D6336C" },
];

/**
 * The order rooms are listed in on screen: command first, the busy rooms next, then the rooms
 * nobody works in, and the stations still coming online last. The crew panel (view.ts) shows
 * the rooms with stations in this order and the room jump buttons show them all.
 */
export const ROOM_ORDER: RoomKey[] = ["bridge", "opscenter", "ops", "science", "shuttle", "pideck", "lounge", "engineering", "comms"];

/** The spine, west to east. Every door meets it at the point with the same x. */
export const CORRIDOR: Vec[] = [
  [-15, 0],
  [-11.75, 0],
  [-10.4, 0],
  [-4, 0],
  [-3, 0],
  [4.8, 0],
  [11, 0],
  [14.8, 0],
  [20, 0],
];

export type Console = { room: RoomKey; pos: Vec; facing: number };

const N = Math.PI;
const E = Math.PI / 2;
const W = -Math.PI / 2;

/** The Ops center's eight desks along its north wall, west to east, 2 m apart. */
const OPS_CENTER = ["marketplace", "orders", "partners", "data-sync", "ops-lead", "revenue", "customers", "channels"];
/** The server deck's four desks along its west wall, north to south. */
const PI_DECK = ["home-server", "ai-scout", "clips", "portrait"];

export const CONSOLES: Record<string, Console> = {
  captain: { room: "bridge", pos: [23.6, 0], facing: E },
  listings: { room: "ops", pos: [-6.8, -7.3], facing: N },
  social: { room: "ops", pos: [-4.8, -7.3], facing: N },
  "daily-social": { room: "ops", pos: [-2.8, -7.3], facing: N },
  "pricing-north": { room: "ops", pos: [-0.8, -7.3], facing: N },
  "pricing-south": { room: "ops", pos: [1, -7.3], facing: N },
  blog: { room: "science", pos: [-6.8, 7.3], facing: 0 },
  newsletter: { room: "science", pos: [-4.6, 7.3], facing: 0 },
  "seo-audit": { room: "science", pos: [-2.4, 7.3], facing: 0 },
  outreach: { room: "science", pos: [-0.2, 7.3], facing: 0 },
  "away-team": { room: "shuttle", pos: [7.4, 3.4], facing: E },
  "chat-bot": { room: "comms", pos: [-18.2, -1.3], facing: W },
  lookout: { room: "comms", pos: [-18.2, 1.3], facing: W },
  ...Object.fromEntries(OPS_CENTER.map((key, i): [string, Console] => [key, { room: "opscenter", pos: [4 + 2 * i, -7.3], facing: N }])),
  ...Object.fromEntries(PI_DECK.map((key, i): [string, Console] => [key, { room: "pideck", pos: [-12.7, -7.9 + 1.9 * i], facing: W }])),
};

/** Three columns by five rows, 1.8 m by 1.4 m apart. */
export const LOUNGE_SPOTS: Vec[] = [7.6, 6.2, 4.8, 3.4, 2.0].flatMap((z) =>
  [10.7, 12.5, 14.3].map((x): Vec => [x, z]),
);

/** Three columns by two rows in the south end of the bay. */
export const SHUTTLE_SPOTS: Vec[] = [6.2, 7.4].flatMap((z) => [3.9, 5.5, 7.1].map((x): Vec => [x, z]));

/** Away team figures in the shuttle bay seats look north, toward the shuttle. */
export const SHUTTLE_FACING = N;

export type ActivityKind = "sofa" | "replicator" | "chess" | "window" | "reading" | "chat" | "stretch" | "nap";

/**
 * Places an idle crew member can spend a slot at. `facing` is where the figure looks
 * (a nap lies along the bench, head toward `facing`). Chess and chat spots come in pairs
 * that name each other and face each other. The lounge and Engineering spots are for the
 * main ship's crew; the server deck's are only for the server crew (activities.ts).
 */
export type ActivitySpot = { id: string; kind: ActivityKind; room: RoomKey; pos: Vec; facing: number; pair?: string };

export const ACTIVITY_SPOTS: ActivitySpot[] = [
  { id: "sofa-a1", kind: "sofa", room: "lounge", pos: [11.75, 2.7], facing: 0 },
  { id: "sofa-a2", kind: "sofa", room: "lounge", pos: [12.65, 2.7], facing: 0 },
  { id: "sofa-b1", kind: "sofa", room: "lounge", pos: [11.75, 5.1], facing: N },
  { id: "sofa-b2", kind: "sofa", room: "lounge", pos: [12.65, 5.1], facing: N },
  { id: "sofa-c1", kind: "sofa", room: "lounge", pos: [16.75, 2.6], facing: 0 },
  { id: "sofa-c2", kind: "sofa", room: "lounge", pos: [17.65, 2.6], facing: 0 },
  { id: "replicator", kind: "replicator", room: "lounge", pos: [18.4, 6.2], facing: E },
  { id: "chess-1", kind: "chess", room: "lounge", pos: [10.9, 6.6], facing: 0, pair: "chess-2" },
  { id: "chess-2", kind: "chess", room: "lounge", pos: [10.9, 8.0], facing: N, pair: "chess-1" },
  { id: "window-1", kind: "window", room: "lounge", pos: [12.4, 8.2], facing: 0 },
  { id: "window-2", kind: "window", room: "lounge", pos: [13.6, 8.2], facing: 0 },
  { id: "window-3", kind: "window", room: "lounge", pos: [16.8, 8.2], facing: 0 },
  { id: "window-4", kind: "window", room: "lounge", pos: [18.0, 8.2], facing: 0 },
  { id: "read-1", kind: "reading", room: "lounge", pos: [10.9, 3.9], facing: E },
  { id: "read-2", kind: "reading", room: "lounge", pos: [13.5, 3.9], facing: W },
  { id: "read-3", kind: "reading", room: "lounge", pos: [18.5, 3.8], facing: W },
  { id: "read-4", kind: "reading", room: "lounge", pos: [15.9, 3.8], facing: E },
  { id: "stretch-3", kind: "stretch", room: "lounge", pos: [18.6, 7.4], facing: W },
  { id: "chat-a1", kind: "chat", room: "lounge", pos: [10.2, 2.9], facing: N, pair: "chat-a2" },
  { id: "chat-a2", kind: "chat", room: "lounge", pos: [10.2, 1.9], facing: 0, pair: "chat-a1" },
  { id: "chat-b1", kind: "chat", room: "lounge", pos: [14.5, 5.0], facing: N, pair: "chat-b2" },
  { id: "chat-b2", kind: "chat", room: "lounge", pos: [14.5, 4.0], facing: 0, pair: "chat-b1" },
  { id: "chat-c1", kind: "chat", room: "lounge", pos: [16.3, 5.6], facing: E, pair: "chat-c2" },
  { id: "chat-c2", kind: "chat", room: "lounge", pos: [17.3, 5.6], facing: W, pair: "chat-c1" },
  { id: "chat-d1", kind: "chat", room: "lounge", pos: [15.6, 7.0], facing: 0, pair: "chat-d2" },
  { id: "chat-d2", kind: "chat", room: "lounge", pos: [15.6, 8.0], facing: N, pair: "chat-d1" },
  { id: "stretch-1", kind: "stretch", room: "engineering", pos: [-11.0, 2.7], facing: 0 },
  { id: "stretch-2", kind: "stretch", room: "engineering", pos: [-12.9, 2.4], facing: 0 },
  { id: "nap-1", kind: "nap", room: "engineering", pos: [-13.3, 3.8], facing: E },
  { id: "nap-2", kind: "nap", room: "engineering", pos: [-13.3, 6.4], facing: E },
  { id: "pi-bench-1", kind: "sofa", room: "pideck", pos: [-9.55, -5.45], facing: W },
  { id: "pi-bench-2", kind: "sofa", room: "pideck", pos: [-9.55, -4.55], facing: W },
  { id: "pi-window", kind: "window", room: "pideck", pos: [-10.6, -8.2], facing: N },
  { id: "pi-stretch", kind: "stretch", room: "pideck", pos: [-10.9, -6.6], facing: W },
  { id: "pi-read", kind: "reading", room: "pideck", pos: [-10.8, -2.6], facing: W },
];

/**
 * Things the scene draws, `facing` being the way the front of the piece looks.
 * kinds: sofa, armchair, coffee-table, bar, replicator, chess-table, window, bench, plant,
 * crate, shuttle, lift-robot, wall-map, status-panel, globe, tubes, microscope, core, conduit,
 * wall-board (the Ops center's big channel board), server-rack, pi-board (a tiny circuit
 * board), portrait-frame (Talking portrait), clapper (Video clips), rest-bench.
 * A sofa piece seats two (its activity spots sit 0.45 m either side of its centre), and so does
 * a rest-bench (seats along its length, sitting like on a sofa); an armchair seats one at its
 * centre; a bench takes one napper at its centre.
 */
export type Furniture = { kind: string; room: RoomKey; pos: Vec; facing: number };

export const FURNITURE: Furniture[] = [
  { kind: "window", room: "lounge", pos: [13.0, 8.9], facing: N },
  { kind: "window", room: "lounge", pos: [17.4, 8.9], facing: N },
  { kind: "chess-table", room: "lounge", pos: [10.9, 7.3], facing: N },
  { kind: "plant", room: "lounge", pos: [9.9, 8.4], facing: 0 },
  { kind: "plant", room: "lounge", pos: [19.1, 8.6], facing: 0 },
  { kind: "plant", room: "lounge", pos: [19.1, 1.5], facing: 0 },
  { kind: "bar", room: "lounge", pos: [10.0, 5.0], facing: E },
  { kind: "replicator", room: "lounge", pos: [19.2, 6.2], facing: W },
  { kind: "coffee-table", room: "lounge", pos: [12.2, 3.9], facing: N },
  { kind: "coffee-table", room: "lounge", pos: [17.2, 3.8], facing: N },
  { kind: "sofa", room: "lounge", pos: [12.2, 2.7], facing: 0 },
  { kind: "sofa", room: "lounge", pos: [12.2, 5.1], facing: N },
  { kind: "sofa", room: "lounge", pos: [17.2, 2.6], facing: 0 },
  { kind: "armchair", room: "lounge", pos: [10.9, 3.9], facing: E },
  { kind: "armchair", room: "lounge", pos: [13.5, 3.9], facing: W },
  { kind: "armchair", room: "lounge", pos: [18.5, 3.8], facing: W },
  { kind: "armchair", room: "lounge", pos: [15.9, 3.8], facing: E },
  { kind: "wall-map", room: "ops", pos: [-2.8, -8.9], facing: 0 },
  { kind: "status-panel", room: "ops", pos: [-6.8, -8.9], facing: 0 },
  { kind: "status-panel", room: "ops", pos: [1.0, -8.9], facing: 0 },
  { kind: "wall-board", room: "opscenter", pos: [11.0, -8.9], facing: 0 },
  { kind: "status-panel", room: "opscenter", pos: [3.2, -8.9], facing: 0 },
  { kind: "status-panel", room: "opscenter", pos: [18.8, -8.9], facing: 0 },
  { kind: "plant", room: "opscenter", pos: [3.1, -1.6], facing: 0 },
  { kind: "plant", room: "opscenter", pos: [18.9, -1.6], facing: 0 },
  { kind: "globe", room: "science", pos: [-6.2, 3.2], facing: 0 },
  { kind: "tubes", room: "science", pos: [-7.4, 5.2], facing: E },
  { kind: "microscope", room: "science", pos: [0.6, 3.4], facing: W },
  { kind: "shuttle", room: "shuttle", pos: [4.6, 3.8], facing: 0 },
  { kind: "crate", room: "shuttle", pos: [3.0, 2.0], facing: 0 },
  { kind: "crate", room: "shuttle", pos: [3.1, 8.3], facing: 0 },
  { kind: "crate", room: "shuttle", pos: [8.0, 8.4], facing: 0 },
  { kind: "lift-robot", room: "shuttle", pos: [7.9, 5.5], facing: W },
  { kind: "core", room: "engineering", pos: [-11.75, 5.2], facing: 0 },
  { kind: "conduit", room: "engineering", pos: [-9.95, 3.2], facing: W },
  { kind: "conduit", room: "engineering", pos: [-9.95, 5.2], facing: W },
  { kind: "conduit", room: "engineering", pos: [-9.95, 7.2], facing: W },
  { kind: "conduit", room: "engineering", pos: [-11.75, 7.7], facing: N },
  { kind: "bench", room: "engineering", pos: [-13.3, 3.8], facing: E },
  { kind: "bench", room: "engineering", pos: [-13.3, 6.4], facing: E },
  { kind: "server-rack", room: "pideck", pos: [-13.55, -8.55], facing: E },
  { kind: "pi-board", room: "pideck", pos: [-11.7, -8.6], facing: 0 },
  { kind: "clapper", room: "pideck", pos: [-13.6, -5.05], facing: E },
  { kind: "portrait-frame", room: "pideck", pos: [-13.85, -3.15], facing: E },
  { kind: "window", room: "pideck", pos: [-10.6, -8.9], facing: 0 },
  { kind: "rest-bench", room: "pideck", pos: [-9.55, -5.0], facing: W },
  { kind: "armchair", room: "pideck", pos: [-10.8, -2.6], facing: W },
];

/** A closed lap for the cleaning robot along the corridor (it runs from the last point back to the first). */
export const ROBOT_LOOP: Vec[] = [
  [-14.2, 0.55],
  [19.6, 0.55],
  [19.6, -0.55],
  [-14.2, -0.55],
];

export function roomAt(p: Vec): RoomKey | null {
  for (const r of ROOMS) {
    if (p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.z && p[1] <= r.z + r.d) return r.key;
  }
  return null;
}

const roomOf = (key: RoomKey): Room => ROOMS.find((r) => r.key === key) as Room;

const SPINE_START = CORRIDOR[0][0];
const SPINE_END = CORRIDOR[CORRIDOR.length - 1][0];

/** Where a walker joins the spine: its room door (if it is in a room) and the x it meets the spine at. */
function exitOf(p: Vec): { door: Vec | null; x: number } {
  const key = roomAt(p);
  if (!key) return { door: null, x: Math.min(SPINE_END, Math.max(SPINE_START, p[0])) };
  const door = roomOf(key).door;
  return { door, x: door[0] };
}

const same = (a: Vec, b: Vec): boolean => a[0] === b[0] && a[1] === b[1];

/**
 * Waypoints from `from` to `to`, ending at `to`: own door, spine points in order, target door.
 * A walker already in the corridor joins the spine where it stands, so it never backtracks.
 * Consecutive duplicate points are dropped.
 */
export function route(from: Vec, to: Vec): Vec[] {
  const a = roomAt(from);
  if (a !== null && a === roomAt(to)) return [to];

  const start = exitOf(from);
  const end = exitOf(to);
  const points: Vec[] = [from];
  if (start.door) points.push(start.door);
  points.push([start.x, 0]);
  const dir = end.x >= start.x ? 1 : -1;
  const ordered = dir === 1 ? CORRIDOR : [...CORRIDOR].reverse();
  for (const c of ordered) {
    if ((c[0] - start.x) * dir > 0 && (end.x - c[0]) * dir > 0) points.push(c);
  }
  points.push([end.x, 0]);
  if (end.door) points.push(end.door);
  points.push(to);
  return points.filter((p, i) => i === 0 || !same(p, points[i - 1]));
}
