import { useCallback, useEffect, useRef, useState } from "react";
import { createShipSound, type ShipSound } from "./sound";

const KEY = "bridge-sound";
/** The toggle's own pointer and key events are handled by its click, not as the first gesture. */
const TOGGLE_SELECTOR = ".bar-sound";
/** A start that has not taken effect by now was refused by the browser: show the hint. */
const HINT_DELAY_MS = 300;

function readPreference(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

function writePreference(on: boolean) {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Storage can be blocked; the toggle still works for this visit.
  }
}

export type ShipSoundControl = {
  /** The toggle is on. */
  on: boolean;
  /**
   * On, but the browser has not let the audio start: a stored "on" before the first gesture, or a
   * start it refused. Not during the moment a normal click takes to start it.
   */
  waitingForGesture: boolean;
  toggle: () => void;
};

/**
 * Owns the one ShipSound for the page. Off by default; a stored "on" still waits for the first
 * user gesture before any audio exists. `finishSeq` goes up once per poll in which something
 * finished (a chime each time); `waiting` lists the stations now waiting for you, or null while
 * there is no good state (an alert each time one joins the list).
 */
export function useShipSound(finishSeq: number, waiting: string[] | null): ShipSoundControl {
  const [on, setOn] = useState(readPreference);
  const [running, setRunning] = useState(false);
  const [stalled, setStalled] = useState(on);
  const sound = useRef<ShipSound | null>(null);
  const stallTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The toggle already tried to start a waiting sound; the next press turns it off. */
  const kicked = useRef(false);

  const ensure = useCallback((): ShipSound => {
    if (!sound.current) {
      const made = createShipSound();
      made.onChange(() => setRunning(made.running()));
      sound.current = made;
    }
    return sound.current;
  }, []);

  const begin = useCallback(() => {
    const made = ensure();
    made.start();
    clearTimeout(stallTimer.current);
    stallTimer.current = setTimeout(() => {
      if (!made.running()) setStalled(true);
    }, HINT_DELAY_MS);
  }, [ensure]);

  useEffect(() => {
    if (!running) return;
    setStalled(false);
    kicked.current = false;
  }, [running]);

  const toggle = useCallback(() => {
    // On but still waiting: this press is the gesture the browser wanted, so start rather than stop.
    if (on && !running && !kicked.current) {
      kicked.current = true;
      begin();
      return;
    }
    const next = !on;
    kicked.current = false;
    setOn(next);
    writePreference(next);
    if (next) {
      setStalled(false);
      begin();
    } else sound.current?.stop();
  }, [on, running, begin]);

  // On but not running (a stored "on", or a browser that refused to start): try again on each
  // gesture anywhere until the context really runs. Not every event counts as a user activation
  // (a touch pointerdown or an Escape key press does not), so the first one may not be enough.
  useEffect(() => {
    if (!on || running) return;
    const onGesture = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(TOGGLE_SELECTOR)) return;
      begin();
    };
    const detach = () => {
      document.removeEventListener("pointerdown", onGesture, true);
      document.removeEventListener("pointerup", onGesture, true);
      document.removeEventListener("keydown", onGesture, true);
    };
    document.addEventListener("pointerdown", onGesture, true);
    document.addEventListener("pointerup", onGesture, true);
    document.addEventListener("keydown", onGesture, true);
    return detach;
  }, [on, running, begin]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) sound.current?.stop();
      else if (on) sound.current?.start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [on]);

  useEffect(
    () => () => {
      clearTimeout(stallTimer.current);
      sound.current?.dispose();
      sound.current = null;
    },
    [],
  );

  const seenFinish = useRef(finishSeq);
  useEffect(() => {
    if (finishSeq === seenFinish.current) return;
    seenFinish.current = finishSeq;
    if (on) sound.current?.chime();
    // Only a new finish should chime, not turning the sound on later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishSeq]);

  const waitingKey = waiting ? [...waiting].sort().join("|") : null;
  const prevWaiting = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (waitingKey === null) return;
    const now = new Set(waitingKey ? waitingKey.split("|") : []);
    const before = prevWaiting.current;
    prevWaiting.current = now;
    if (before && on && [...now].some((key) => !before.has(key))) sound.current?.alert();
    // `on` is read at the moment of the change; turning the sound on is not a transition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingKey]);

  return { on, waitingForGesture: on && !running && stalled, toggle };
}
