import type { StationView } from "../types";
import { stationButtonId } from "../view";
import CrewFigure from "./CrewFigure";

type Props = { view: StationView; onOpen: (key: string) => void };

/** One post on the deck: crew figure, console pill with name and status, readout bar. */
export default function Station({ view, onOpen }: Props) {
  return (
    <button
      type="button"
      id={stationButtonId(view.key)}
      className="station"
      data-status={view.status}
      data-division={view.division}
      aria-label={`${view.name}: ${view.text}`}
      onClick={() => onOpen(view.key)}
    >
      <span className="station-figure">
        <CrewFigure division={view.division} status={view.status} />
        {view.count > 1 && <span className="station-count">{`×${view.count}`}</span>}
      </span>
      <span className="station-console">
        <span className="station-name">{view.name}</span>
        <span className="station-text">{view.text}</span>
        <span className="station-bar" />
      </span>
    </button>
  );
}
