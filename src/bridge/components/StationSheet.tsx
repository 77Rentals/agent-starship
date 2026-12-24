import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import type { LogLine, StationView } from "../types";
import { shipTime, logText } from "../view";

type Props = {
  view: StationView;
  /** This station's log lines, oldest first, as the server sends them. */
  log: LogLine[];
  onClose: () => void;
  /** Only passed when the 3D world is on: the camera follows this crew member. */
  onFollow?: () => void;
};

const MAX_LINES = 10;

const latest = (log: LogLine[], kind: LogLine["kind"]) =>
  log.reduce<number | undefined>((t, l) => (l.kind === kind && (t === undefined || l.at > t) ? l.at : t), undefined);

/** Details for one station, as a modal dialog over the deck. */
export default function StationSheet({ view, log, onClose, onFollow }: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Keep Tab inside the dialog.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !dialogRef.current) return;
    const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
      'button, [href], [tabindex]:not([tabindex="-1"])',
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const onBackdrop = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  // Routines carry their own start and end; for the others the log is the record.
  const lastStart = view.lastStart ?? latest(log, "start");
  const lastEnd = view.lastEnd ?? latest(log, "finished");
  const meta = [{ key: view.key, name: view.name, division: view.division }];
  const lines = [...log].reverse().slice(0, MAX_LINES);

  return (
    <div className="sheet-backdrop" onClick={onBackdrop}>
      <div
        ref={dialogRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-division={view.division}
        data-status={view.status}
        onKeyDown={onKeyDown}
      >
        <div className="sheet-head">
          <h2 id={titleId} className="sheet-title">
            {view.name}
          </h2>
          {onFollow && (
            <button type="button" className="sheet-follow" onClick={onFollow}>
              Follow
            </button>
          )}
          <button ref={closeRef} type="button" className="sheet-close" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="sheet-status">
          <span className="sheet-lamp" aria-hidden="true" />
          {view.text}
          {view.count > 1 && <span className="sheet-count">{` (${view.count} sessions)`}</span>}
        </p>
        <dl className="sheet-times">
          <div>
            <dt>Last start</dt>
            <dd>{lastStart === undefined ? "None yet" : shipTime(lastStart)}</dd>
          </div>
          <div>
            <dt>Last end</dt>
            <dd>{lastEnd === undefined ? "None yet" : shipTime(lastEnd)}</dd>
          </div>
        </dl>
        <h3 className="sheet-subtitle">Recent activity</h3>
        {lines.length > 0 ? (
          <ol className="sheet-log">
            {lines.map((l, i) => (
              <li key={`${l.at}-${i}`}>{logText(l, meta)}</li>
            ))}
          </ol>
        ) : (
          <p className="sheet-empty">Nothing logged for this station yet.</p>
        )}
        <p className="sheet-note">Times are ship time.</p>
      </div>
    </div>
  );
}
