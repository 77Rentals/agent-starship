import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchBridge } from "./api";
import type { BridgeResult } from "./api";
import CrewPanel from "./components/CrewPanel";
import Deck from "./components/Deck";
import RoomJumps from "./components/RoomJumps";
import StationSheet from "./components/StationSheet";
import Ticker from "./components/Ticker";
import Toasts, { type ToastItem } from "./components/Toast";
import TopBar from "./components/TopBar";
import Viewscreen from "./components/Viewscreen";
import { detectReactions } from "./reactions";
import { STATIONS } from "./stations";
import { useShipSound } from "./useShipSound";
import type { BridgeState } from "./types";
import { shipTime, isOffline, logText, pcSeen, piChip, stationButtonId, stationViews } from "./view";
import { crewCounts, crewGoals } from "./world/crew";
import type { RoomKey } from "./world/layout";
import { isNight } from "./world/props/logic";
import { canUseWebGL } from "./world/webgl";
import { WorldBoundary } from "./world/WorldBoundary";

// Three.js lives in this chunk only; the entry bundle never imports it.
const World = lazy(() => import("./world/World"));

const POLL_MS = 3000;
// After this long without a good poll the deck dims and shows its age.
const STALE_MS = 60_000;
// After a sheet closes the camera lingers on that station this long.
const RELEASE_MS = 2500;
// The film mode exit button fades after this long without pointer movement.
const FILM_IDLE_MS = 3000;
// A "Mission complete" toast stays this long; at most this many show at once.
const TOAST_MS = 4000;
const TOAST_MAX = 3;
const NO_TOASTS: ToastItem[] = [];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** The previous value while a new one has the same content, so a poll that changes nothing keeps its props. */
function useSameContent<T>(value: T): T {
  const kept = useRef<{ key: string; value: T } | null>(null);
  const key = JSON.stringify(value);
  if (kept.current === null || kept.current.key !== key) kept.current = { key, value };
  return kept.current.value;
}

type Finishes = {
  /** Per station, how many finishes the page has seen: the ship cheers when a number goes up. */
  cheers: Record<string, number>;
  /** The stations that finished in the latest poll that had any. */
  batch: { seq: number; stations: string[] };
};

/**
 * Stations that finished since the last good state, worked out once per new state (so in the
 * same render as the new goals). Failed polls leave the last good state in place, and the first
 * state of the visit only sets the baseline.
 */
function useFinishes(state: BridgeState | null): Finishes {
  const track = useRef<{ lastGood: BridgeState | null; out: Finishes }>({
    lastGood: null,
    out: { cheers: {}, batch: { seq: 0, stations: [] } },
  });
  const t = track.current;
  if (state && state !== t.lastGood) {
    const found = detectReactions(t.lastGood, state);
    t.lastGood = state;
    if (found.length) {
      const cheers = { ...t.out.cheers };
      for (const r of found) cheers[r.station] = (cheers[r.station] ?? 0) + 1;
      t.out = { cheers, batch: { seq: t.out.batch.seq + 1, stations: found.map((r) => r.station) } };
    }
  }
  return t.out;
}

const stationName = (key: string) => STATIONS.find((s) => s.key === key)?.name ?? key;

export default function App() {
  const [result, setResult] = useState<BridgeResult | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  // Receipt time (client clock, ms) of the last good poll, and whether the
  // polls have been failing for longer than STALE_MS since then.
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Decided once per visit; a lost context or a failed scene drops to 2D for good.
  const [use3d, setUse3d] = useState(() => canUseWebGL() && !prefersReducedMotion());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [film, setFilm] = useState(false);
  const [filmIdle, setFilmIdle] = useState(false);
  // Camera: the crew member the camera follows, and room jumps and resets for the ship.
  const [followId, setFollowId] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<{ room: RoomKey; nonce: number } | null>(null);
  const [resetNonce, setResetNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    // Local to this effect run, so StrictMode's second run is not blocked by the first.
    let inFlight = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let okAt: number | null = null;

    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await fetchBridge();
        if (!alive) return;
        // A failed poll keeps the last good view.
        setResult((prev) => (next.kind === "error" && prev?.kind === "ok" ? prev : next));
        setReconnecting(next.kind === "error");
        if (next.kind === "ok") {
          okAt = Date.now();
          setLastOkAt(okAt);
        }
        setStale(next.kind === "error" && okAt !== null && Date.now() - okAt >= STALE_MS);
      } finally {
        inFlight = false;
      }
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      timer = setInterval(() => {
        if (!document.hidden) void load();
      }, POLL_MS);
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        void load();
        start();
      }
    };

    void load();
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const state = result?.kind === "ok" ? result.state : null;
  const views = useMemo(() => (state ? stationViews(state, STATIONS) : []), [state]);
  const nowSec = state?.now ?? 0;
  const freshGoals = useMemo(() => crewGoals(views, nowSec), [views, nowSec]);
  const goals = useSameContent(freshGoals);
  const filmOn = film && use3d;
  const { cheers, batch } = useFinishes(state);
  const waitingKeys = useMemo(
    () => (state ? views.filter((v) => v.status === "waiting").map((v) => v.key) : null),
    [state, views],
  );
  const shipSound = useShipSound(batch.seq, waitingKeys);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const toastSeq = useRef(0);
  const dismissToast = useCallback((id: number) => {
    clearTimeout(toastTimers.current.get(id));
    toastTimers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);
  useEffect(() => {
    if (batch.seq === 0) return;
    const added = batch.stations.map((key) => ({ id: ++toastSeq.current, text: `Mission complete: ${stationName(key)}` }));
    for (const t of added) toastTimers.current.set(t.id, setTimeout(() => dismissToast(t.id), TOAST_MS));
    // Each one goes on top in turn, so the last of the batch ends up first.
    const onTop = [...added].reverse();
    setToasts((list) => [...onTop, ...list].slice(0, TOAST_MAX));
  }, [batch, dismissToast]);
  useEffect(() => {
    const timers = toastTimers.current;
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, []);

  const releaseTimer = useRef<ReturnType<typeof setTimeout>>();
  const openedFrom = useRef<"panel" | "world">("panel");
  const worldRef = useRef<HTMLElement>(null);
  const filmButtonRef = useRef<HTMLButtonElement>(null);
  const exitFilmRef = useRef<HTMLButtonElement>(null);
  const refocusFilmButton = useRef(false);

  useEffect(() => () => clearTimeout(releaseTimer.current), []);

  const openStation = useCallback((key: string, from: "panel" | "world") => {
    clearTimeout(releaseTimer.current);
    openedFrom.current = from;
    setFollowId((current) => (current === key ? current : null));
    setFocusId(key);
    setOpenKey(key);
  }, []);

  const openFromPanel = useCallback((key: string) => openStation(key, "panel"), [openStation]);

  const selectFromWorld = useCallback(
    (key: string) => {
      if (filmOn) {
        clearTimeout(releaseTimer.current);
        setFocusId((current) => (current === key ? null : key));
      } else {
        openStation(key, "world");
      }
    },
    [filmOn, openStation],
  );

  const closeSheet = useCallback(() => {
    setOpenKey(null);
    clearTimeout(releaseTimer.current);
    releaseTimer.current = setTimeout(() => setFocusId(null), RELEASE_MS);
  }, []);

  const dropTo2d = useCallback(() => {
    setUse3d(false);
    setFilm(false);
  }, []);

  const enterFilm = useCallback(() => {
    setFollowId(null);
    setFilmIdle(false);
    setFilm(true);
  }, []);

  const endFollow = useCallback(() => setFollowId(null), []);
  // The Stop button goes away with the chip, so the focus moves to the ship view.
  const stopFollowing = useCallback(() => {
    setFollowId(null);
    worldRef.current?.focus({ preventScroll: true });
  }, []);

  const jumpToRoom = useCallback((room: RoomKey) => {
    setFollowId(null);
    setJumpTo((prev) => ({ room, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const resetView = useCallback(() => {
    setFollowId(null);
    setResetNonce((n) => n + 1);
  }, []);

  const exitFilm = useCallback(() => {
    refocusFilmButton.current = true;
    clearTimeout(releaseTimer.current);
    setFocusId(null);
    setFilm(false);
  }, []);

  // Film mode: Escape leaves, the page stops scrolling, and the exit button
  // fades while the pointer rests.
  useEffect(() => {
    if (!filmOn) {
      if (refocusFilmButton.current) {
        refocusFilmButton.current = false;
        filmButtonRef.current?.focus();
      }
      return;
    }
    exitFilmRef.current?.focus({ preventScroll: true });
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      setFilmIdle(false);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => setFilmIdle(true), FILM_IDLE_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitFilm();
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(idleTimer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [filmOn, exitFilm]);

  // When a sheet closes, focus goes back to the row or station that opened it,
  // or to the ship view when a figure did.
  const lastOpen = useRef<string | null>(null);
  useEffect(() => {
    if (openKey) {
      lastOpen.current = openKey;
    } else if (lastOpen.current) {
      const target =
        openedFrom.current === "world" && worldRef.current
          ? worldRef.current
          : document.getElementById(stationButtonId(lastOpen.current));
      target?.focus({ preventScroll: openedFrom.current === "world" });
      lastOpen.current = null;
    }
  }, [openKey]);

  if (!result) {
    return (
      <main className="bridge">
        <p className="bridge-note">Opening the bridge...</p>
      </main>
    );
  }

  if (result.kind === "error" || !state) {
    return (
      <main className="bridge">
        <h1>Agent Starship</h1>
        <p className="bridge-note">Cannot reach the bridge. Trying again.</p>
      </main>
    );
  }

  // The main ship's contact only: the server deck neither raises nor clears the banner (it has its own chip).
  const pcLast = pcSeen(state);
  const offlineText = isOffline(state)
    ? `Ship at rest, ${pcLast === null ? "no contact yet" : `last contact ${shipTime(pcLast)}`}`
    : undefined;
  const newestFirst = [...state.log].reverse().map((line) => logText(line, STATIONS));
  const open = openKey ? views.find((v) => v.key === openKey) : undefined;
  const counts = crewCounts(views, state.log, state.now);
  const awayTeam = views.find((v) => v.key === "away-team");
  const shuttle = awayTeam?.status === "working" || awayTeam?.status === "waiting" ? "away" : "parked";

  // The 2D deck: used with no WebGL or reduced motion, and when the 3D scene fails.
  const flat = (
    <div className="bridge-flat">
      <Viewscreen log={newestFirst} offlineText={offlineText} />
      <Deck stations={views} onOpen={openFromPanel} />
    </div>
  );

  const classes = ["bridge", "bridge-live"];
  if (use3d) classes.push("bridge-3d");
  if (filmOn) classes.push("bridge-film");
  if (stale) classes.push("bridge-stale");

  return (
    <main className={classes.join(" ")}>
      {!filmOn && (
        <TopBar
          now={state.now}
          counts={counts}
          reconnecting={reconnecting}
          lastUpdate={stale && lastOkAt !== null ? shipTime(Math.floor(lastOkAt / 1000)) : null}
          onFilm={use3d ? enterFilm : undefined}
          filmButtonRef={filmButtonRef}
          sound={{ on: shipSound.on, hint: shipSound.waitingForGesture, onToggle: shipSound.toggle }}
          pi={piChip(state)}
        />
      )}
      {use3d ? (
        // The boundary swaps the whole shell for the deck, so the crew panel and the deck
        // (which share station button ids) are never on the page together.
        <WorldBoundary fallback={flat} onError={dropTo2d}>
          <div className="bridge-shell">
            <section ref={worldRef} className="world-frame" aria-label="Ship" tabIndex={-1}>
              <Suspense
                fallback={
                  <p className="world-loading" role="status">
                    Opening the ship
                  </p>
                }
              >
                <World
                  goals={goals}
                  focusId={focusId}
                  onSelect={selectFromWorld}
                  filmMode={filmOn}
                  onContextLost={dropTo2d}
                  night={isNight(state.now)}
                  shuttle={shuttle}
                  viewscreenText={
                    // Quiet only when nothing has finished this hour and nobody is at work or waiting.
                    counts.finishedThisHour + counts.atWork + counts.waiting > 0
                      ? `${counts.finishedThisHour} finished this hour`
                      : "All quiet"
                  }
                  cheers={cheers}
                  followId={filmOn ? null : followId}
                  onFollowEnd={endFollow}
                  jumpTo={jumpTo}
                  resetNonce={resetNonce}
                />
              </Suspense>
              {offlineText && !filmOn && (
                <p className="world-offline" role="status">
                  {offlineText}
                </p>
              )}
              {followId && !filmOn && (
                <div className="world-follow">
                  <span role="status">{`Following ${stationName(followId)}`}</span>
                  <button type="button" className="world-follow-stop" aria-label="Stop following" onClick={stopFollowing}>
                    Stop
                  </button>
                </div>
              )}
            </section>
            {!filmOn && <RoomJumps onJump={jumpToRoom} onReset={resetView} />}
            {!filmOn && <CrewPanel stations={views} selected={focusId} onSelect={openFromPanel} />}
            {!filmOn && <Ticker lines={newestFirst} />}
          </div>
        </WorldBoundary>
      ) : (
        flat
      )}
      {/* A recording of film mode still says what it shows. */}
      {filmOn && <p className="film-note">Simulated demo</p>}
      {filmOn && (
        <button
          ref={exitFilmRef}
          type="button"
          className="film-exit"
          data-idle={filmIdle ? "true" : undefined}
          onClick={exitFilm}
        >
          Exit film mode
        </button>
      )}
      <Toasts items={filmOn ? NO_TOASTS : toasts} onDismiss={dismissToast} />
      {open && (
        <StationSheet
          view={open}
          log={state.log.filter((line) => line.station === open.key)}
          onClose={closeSheet}
          onFollow={
            use3d && !filmOn
              ? () => {
                  setFollowId(open.key);
                  closeSheet();
                }
              : undefined
          }
        />
      )}
    </main>
  );
}
