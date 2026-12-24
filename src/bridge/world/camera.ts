import { SHIP_BOUNDS } from "./dimensions";
import { fitZoom, type Box } from "./fit";
import { ROOMS, type RoomKey } from "./layout";
import { KEEL_BOTTOM_Y, STERN_X } from "./props/Hull";

/**
 * Camera direction: about 35 degrees down. On a wide screen it looks from the south west so
 * the ship runs left to right with the bridge on the right; on a tall screen (phones, vertical video)
 * it swings round behind the engines so the ship runs up the screen, bridge at the top.
 */
export const ELEVATION = 0.62;
export const AZIMUTH = -0.55;
export const AZIMUTH_TALL = -1.15;
export const azimuthFor = (aspect: number) => (aspect < 0.9 ? AZIMUTH_TALL : AZIMUTH);

/**
 * Free frame left round the whole ship at the start view. On a tall screen the long ship is held
 * by the width and the frame has room above and below, so it gets a slimmer margin.
 */
export const fitMarginFor = (aspect: number) => (aspect < 0.9 ? 0.04 : 0.08);

export const FIT_CENTER = [
  (SHIP_BOUNDS.minX + SHIP_BOUNDS.maxX) / 2,
  0.3,
  (SHIP_BOUNDS.minZ + SHIP_BOUNDS.maxZ) / 2,
] as const;

/**
 * What the camera keeps in frame: the hull and engines, up to the top of the tallest props.
 * Update it if the ship changes shape: x and z follow SHIP_BOUNDS (dimensions.ts), minX is the
 * tip of the engine plumes at full pulse and minY the bottom of the keel (both props/Hull.tsx),
 * maxY the top of the Engineering core.
 */
export const FIT_BOX: Box = { ...SHIP_BOUNDS, minX: Math.min(SHIP_BOUNDS.minX, STERN_X) - 0.1, minY: KEEL_BOTTOM_Y, maxY: 2.6 };

/** How far past the ship's edge the camera target may wander, in metres. */
const MARGIN = 1;

/** The camera target on the floor, kept over the ship plus a small margin so the ship is never lost. */
export function clampTarget(x: number, z: number): [number, number] {
  return [
    Math.min(SHIP_BOUNDS.maxX + MARGIN, Math.max(SHIP_BOUNDS.minX - MARGIN, x)),
    Math.min(SHIP_BOUNDS.maxZ + MARGIN, Math.max(SHIP_BOUNDS.minZ - MARGIN, z)),
  ];
}

type Point3 = { x: number; y: number; z: number };

/**
 * Puts the camera back at `distance` from the target along the same line of sight. Zoom to the
 * pointer slides an orthographic camera sideways and re-aims at the floor, which changes the
 * distance a little each time; left alone, it would end up inside the ship. True if it moved.
 */
export function restoreRadius(pos: Point3, target: Point3, distance: number): boolean {
  const dx = pos.x - target.x;
  const dy = pos.y - target.y;
  const dz = pos.z - target.z;
  const r = Math.hypot(dx, dy, dz);
  if (r === 0 || Math.abs(r - distance) <= 1e-3) return false;
  const k = distance / r;
  pos.x = target.x + dx * k;
  pos.y = target.y + dy * k;
  pos.z = target.z + dz * k;
  return true;
}

/**
 * A screen direction turned into a floor direction for a camera at this azimuth: dx to the
 * right of the screen, dz toward the top. Diagonals are no longer than straight steps.
 */
export function panStep(azimuth: number, dx: number, dz: number): [number, number] {
  const len = Math.hypot(dx, dz);
  const k = len > 1 ? 1 / len : 1;
  const c = Math.cos(azimuth);
  const s = Math.sin(azimuth);
  return [(dx * c - dz * s) * k, (-dx * s - dz * c) * k];
}

/** How much of the view a room fills after a room jump. */
const ROOM_FILL = 0.7;

/**
 * Where to look to frame one room: its centre on the floor, and the zoom as a multiple of the
 * whole-ship fit (so it holds for any canvas of this aspect).
 */
export function roomFrame(
  room: RoomKey,
  aspect: number,
  azimuth = azimuthFor(aspect),
): { target: [number, number, number]; zoom: number } {
  const r = ROOMS.find((x) => x.key === room) ?? ROOMS[0];
  const target: [number, number, number] = [r.x + r.w / 2, 0.3, r.z + r.d / 2];
  const box: Box = { minX: r.x, maxX: r.x + r.w, minY: 0, maxY: 2.2, minZ: r.z, maxZ: r.z + r.d };
  const w = Math.max(aspect, 0.01) * 1000;
  const roomFit = fitZoom(w, 1000, box, target, [azimuth], ELEVATION, 1 - ROOM_FILL);
  const shipFit = fitZoom(w, 1000, FIT_BOX, FIT_CENTER, [azimuthFor(aspect)], ELEVATION, fitMarginFor(aspect));
  return { target, zoom: roomFit / shipFit };
}

const PAN_KEYS: Record<string, [number, number]> = {
  arrowup: [0, 1],
  w: [0, 1],
  arrowdown: [0, -1],
  s: [0, -1],
  arrowleft: [-1, 0],
  a: [-1, 0],
  arrowright: [1, 0],
  d: [1, 0],
};

export const panKeyOf = (key: string): string | null => {
  const k = key.toLowerCase();
  return k in PAN_KEYS ? k : null;
};

/**
 * Arrow keys and WASD pan the deck while the focus is on the page itself, the ship or the room
 * buttons, or while the pointer rests over the ship. Never with a modifier held, nor in a field or dialog.
 */
export function shouldPanFromKey(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
  active: Element | null,
  pointerOverWorld = false,
): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || panKeyOf(e.key) === null) return false;
  if (!active) return true;
  if (active.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')) return false;
  if (active instanceof HTMLElement && active.isContentEditable) return false;
  if (active === active.ownerDocument.body || active === active.ownerDocument.documentElement) return true;
  return Boolean(active.closest(".world-frame, .room-jumps")) || pointerOverWorld;
}

/** Pointer travel in pixels that makes a press a drag, so a plain click on a figure leaves the camera be. */
export const DRAG_PX = 5;

/**
 * What a pointer drag on the ship does, as OrbitControls maps it: "rotate" (left button, or right
 * with Shift, Ctrl or Cmd; one finger sideways), "move" (pan, dolly or pinch) or "none" (too short,
 * or one finger moving mostly up or down, which scrolls the page on a phone).
 */
export function dragKind(d: {
  pointerType: string;
  /** Pointers down on the ship right now. */
  pointers: number;
  /** Mouse button pressed at the start of the drag. */
  button: number;
  /** Shift, Ctrl or Cmd held at the start of the drag. */
  modified: boolean;
  dx: number;
  dy: number;
}): "none" | "rotate" | "move" {
  if (Math.hypot(d.dx, d.dy) < DRAG_PX) return "none";
  if (d.pointerType === "touch") {
    if (d.pointers >= 2) return "move";
    return Math.abs(d.dy) > Math.abs(d.dx) ? "none" : "rotate";
  }
  if (d.button === 0) return d.modified ? "move" : "rotate";
  if (d.button === 2) return d.modified ? "rotate" : "move";
  return "move";
}

/** The screen direction of the held pan keys (lower case), opposite keys cancelling out. */
export function keyPan(held: ReadonlySet<string>): [number, number] {
  let dx = 0;
  let dz = 0;
  held.forEach((k) => {
    const d = PAN_KEYS[k];
    if (!d) return;
    dx += d[0];
    dz += d[1];
  });
  return [Math.sign(dx), Math.sign(dz)];
}

/**
 * What manual input stops. A rotation only ends following and a reset turn, so a focus glide or a
 * room jump carries on around it; a pan, zoom, pinch or key pan stops everything the camera was
 * doing on its own (glides, including the way back out after a focus, and zoom goals too).
 */
export function inputCancels(kind: "rotate" | "move"): { follow: boolean; turn: boolean; glide: boolean; zoom: boolean } {
  const move = kind === "move";
  return { follow: true, turn: true, glide: move, zoom: move };
}
