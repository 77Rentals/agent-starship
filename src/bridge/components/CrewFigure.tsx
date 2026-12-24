import type { StationStatus } from "../types";

type Props = { division: string; status: StationStatus };

/**
 * One crew member at their post, seen from the front. Command sits in a chair
 * with armrests; everyone else works a console. Colors and motion come from
 * bridge.css through the data attributes.
 */
export default function CrewFigure({ division, status }: Props) {
  const chair = division === "command";
  return (
    <svg
      className="crew"
      data-status={status}
      data-division={division}
      viewBox="0 0 80 72"
      aria-hidden="true"
      focusable="false"
    >
      {status === "waiting" && <circle className="crew-ring" cx="40" cy="38" r="31" />}
      {chair && <rect className="crew-chair crew-fill" x="17" y="9" width="46" height="52" rx="14" />}
      <g className="crew-body">
        <path className="crew-uniform crew-fill" d="M15 66 C15 47 25 39 40 39 C55 39 65 47 65 66 Z" />
        <path className="crew-collar" d="M33 40 L40 47 L47 40" />
        <rect className="crew-skin crew-fill" x="36" y="31" width="8" height="10" rx="3" />
        <circle className="crew-skin crew-fill" cx="40" cy="24" r="10" />
        <path className="crew-hair" d="M30.5 22 C31 14 36 12 40 12 C44 12 49 14 49.5 22 C46 18.5 34 18.5 30.5 22 Z" />
      </g>
      {chair ? (
        <>
          <rect className="crew-arm crew-fill" x="6" y="52" width="18" height="9" rx="4.5" />
          <rect className="crew-arm crew-fill" x="56" y="52" width="18" height="9" rx="4.5" />
        </>
      ) : (
        <>
          <rect className="crew-console crew-fill" x="5" y="55" width="70" height="16" rx="8" />
          <rect className="crew-screen" x="14" y="60" width="52" height="4" rx="2" />
        </>
      )}
      <g className="crew-hands">
        <ellipse className="crew-skin crew-fill crew-hand-l" cx={chair ? 17 : 29} cy={chair ? 52 : 55} rx="4" ry="3" />
        <ellipse className="crew-skin crew-fill crew-hand-r" cx={chair ? 63 : 51} cy={chair ? 52 : 55} rx="4" ry="3" />
      </g>
    </svg>
  );
}
