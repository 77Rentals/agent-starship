import type { Ref } from "react";
import { shipTime, type PiChip } from "../view";
import SoundToggle from "./SoundToggle";
import { greeting } from "../world/crew";

type Props = {
  /** The ship's time, unix seconds. */
  now: number;
  counts: { atWork: number; waiting: number; finishedThisHour: number };
  reconnecting: boolean;
  /** Ship time (HH:MM) of the last good poll, shown once the view is stale. */
  lastUpdate: string | null;
  /** Only passed when the 3D world is on. */
  onFilm?: () => void;
  filmButtonRef?: Ref<HTMLButtonElement>;
  /** The ship sound switch. */
  sound?: { on: boolean; hint: boolean; onToggle: () => void };
  /** The server deck's contact, kept apart from the main ship's (see piChip in view.ts). */
  pi?: PiChip;
};

/** The command strip: greeting, crew counters, ship clock and connection state. */
export default function TopBar({ now, counts, reconnecting, lastUpdate, onFilm, filmButtonRef, sound, pi }: Props) {
  return (
    <header className="bridge-bar">
      <span className="bar-cap" aria-hidden="true" />
      <div className="bar-heading">
        <h1 className="bar-title">Agent Starship</h1>
        <p className="bar-greeting">{greeting(now)}</p>
      </div>
      <p className="bar-readout bar-demo">Simulated demo</p>
      <span className="bar-segments" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <p className="bar-about">
        <span>AI agents at work, shown as a toy crew</span>
        <a href="https://github.com/77Rentals/agent-starship">Source on GitHub</a>
      </p>
      <ul className="bar-counters" aria-label="Crew counts">
        <li className="bar-readout bar-count" data-kind="work" data-active={counts.atWork > 0 || undefined}>
          {`${counts.atWork} at work`}
        </li>
        <li className="bar-readout bar-count" data-kind="waiting" data-active={counts.waiting > 0 || undefined}>
          {`${counts.waiting} waiting`}
        </li>
        <li className="bar-readout bar-count" data-kind="done" data-active={counts.finishedThisHour > 0 || undefined}>
          {`${counts.finishedThisHour} finished this hour`}
        </li>
      </ul>
      <p className="bar-readout bar-clock">{`Ship time ${shipTime(now)}`}</p>
      {pi && (
        <p className="bar-readout bar-pi" data-state={pi.state}>
          {pi.text}
        </p>
      )}
      {reconnecting && (
        <p className="bar-readout bar-alert" role="status">
          Reconnecting
        </p>
      )}
      {lastUpdate !== null && <p className="bar-readout bar-stale">{`Last update ${lastUpdate}`}</p>}
      {sound && <SoundToggle on={sound.on} hint={sound.hint} onToggle={sound.onToggle} />}
      {onFilm && (
        <button ref={filmButtonRef} type="button" className="bar-film" onClick={onFilm}>
          Film mode
        </button>
      )}
    </header>
  );
}
