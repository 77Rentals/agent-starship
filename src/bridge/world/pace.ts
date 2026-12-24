/** Frame spacing while the ship is quiet: about 30 fps. */
export const IDLE_FRAME_MS = 33;
/** Something that moved stays "moving" this long, so a figure easing into its seat stays smooth. */
export const HOLD_MS = 400;
/**
 * Off-duty motion redraws shadows at most this often: every second idle frame, about 15 Hz.
 * Half a frame of slack so timer jitter never skips to every third frame.
 */
export const IDLE_SHADOW_MS = IDLE_FRAME_MS * 1.5;

export type RenderFlags = {
  /** The browser tab is hidden. */
  hidden: boolean;
  /** The ship view is scrolled out of sight. */
  offscreen: boolean;
  film: boolean;
  /** Work or a reaction moves something: full rate and fresh shadows every frame. */
  crewMoving: boolean;
  cameraMoving: boolean;
  /** Off-duty crew or props move: idle rate, shadows every IDLE_SHADOW_MS. */
  idleMoving?: boolean;
  /** Milliseconds since the shadow map was last redrawn. */
  sinceShadow?: number;
};

export type RenderPlan = {
  /** React Three Fiber frameloop: "demand" frames come from a timer or from invalidate(). */
  loop: "never" | "demand";
  /** Draw every display frame instead of every IDLE_FRAME_MS. */
  fullRate: boolean;
  /** Redraw the shadow map this frame. */
  shadows: boolean;
};

/**
 * How hard to draw. Shadows follow the crew only: the sun's shadow camera is fixed, so
 * turning or zooming the view never changes the shadow map.
 */
export function renderPlan(f: RenderFlags): RenderPlan {
  if (f.hidden || f.offscreen) return { loop: "never", fullRate: false, shadows: false };
  const idleShadow = Boolean(f.idleMoving) && (f.sinceShadow ?? Infinity) >= IDLE_SHADOW_MS;
  return {
    loop: "demand",
    fullRate: f.film || f.crewMoving || f.cameraMoving,
    shadows: f.crewMoving || idleShadow,
  };
}

/** Shared by the crew, the camera and the pacer: when each last moved (performance.now ms). */
export type Pace = { crewUntil: number; cameraUntil: number; idleUntil: number };

export const createPace = (): Pace => ({ crewUntil: -Infinity, cameraUntil: -Infinity, idleUntil: -Infinity });

export function markCrew(pace: Pace, now: number): void {
  pace.crewUntil = Math.max(pace.crewUntil, now + HOLD_MS);
}

export function markCamera(pace: Pace, now: number): void {
  pace.cameraUntil = Math.max(pace.cameraUntil, now + HOLD_MS);
}

/** Off-duty motion (walks between activities, stretches, doors, chairs): idle rate, shadows at about 15 Hz. */
export function markIdle(pace: Pace, now: number): void {
  pace.idleUntil = Math.max(pace.idleUntil, now + HOLD_MS);
}

/** The pacer's flags for this moment. */
export function paceFlags(
  pace: Pace,
  now: number,
): { crewMoving: boolean; cameraMoving: boolean; idleMoving: boolean } {
  return { crewMoving: now < pace.crewUntil, cameraMoving: now < pace.cameraUntil, idleMoving: now < pace.idleUntil };
}

/** Props on the move for a reaction (sparkles): full rate like a camera move, shadows left as they are. */
export function markProps(pace: Pace, now: number): void {
  markCamera(pace, now);
}

/**
 * A figure walks or settles at full rate only when work moves it: called to a console
 * (goal pose "sit") or leaving one (still resting at "sit" until it arrives somewhere else).
 * Off-duty walks between activities run at the idle rate.
 */
export function onDutyMove(goalPose: string, restPose: string): boolean {
  return goalPose === "sit" || restPose === "sit";
}

/** Marks a moving figure: full rate for work, idle rate otherwise. */
export function markFigure(pace: Pace, now: number, onDuty: boolean): void {
  if (onDuty) markCrew(pace, now);
  else markIdle(pace, now);
}
