import type { CSSProperties } from "react";
import type { StationView } from "../types";
import { crewGroups, stationButtonId } from "../view";

type Props = {
  stations: StationView[];
  /** The station the camera is on, if any. */
  selected: string | null;
  onSelect: (key: string) => void;
};

/**
 * Every station as a row (status light, name, what it is doing and how many sessions),
 * grouped by the room its console is in under a small heading in the room's colour.
 */
export default function CrewPanel({ stations, selected, onSelect }: Props) {
  const groups = crewGroups(stations);

  return (
    <section className="crew-panel" aria-labelledby="crew-panel-title">
      <div className="crew-panel-head">
        <h2 id="crew-panel-title" className="crew-panel-title">
          Crew
        </h2>
        <span className="crew-panel-rule" aria-hidden="true" />
      </div>
      <div className="crew-list">
        {groups.map((g) => {
          const id = `crew-group-${g.room ?? "crew"}`;
          return (
            <div
              key={id}
              className="crew-group"
              role="group"
              aria-labelledby={id}
              style={{ "--room": g.accent } as CSSProperties}
            >
              <h3 id={id} className="crew-group-title">
                {g.title}
              </h3>
              <ul className="crew-group-list">
                {g.stations.map((v) => (
                  <li key={v.key}>
                    <button
                      type="button"
                      id={stationButtonId(v.key)}
                      className="crew-row"
                      data-status={v.status}
                      data-division={v.division}
                      aria-label={`${v.name}: ${v.text}${v.count > 1 ? `, ${v.count} sessions` : ""}`}
                      aria-current={selected === v.key ? "true" : undefined}
                      onClick={() => onSelect(v.key)}
                    >
                      <span className="crew-row-dot" aria-hidden="true" />
                      <span className="crew-row-name">{v.name}</span>
                      <span className="crew-row-text">{v.text}</span>
                      {v.count > 1 && <span className="crew-row-count">{`×${v.count}`}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
