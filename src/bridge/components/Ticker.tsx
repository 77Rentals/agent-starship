type Props = {
  /** Formatted log lines, newest first. */
  lines: string[];
};

const MAX_LINES = 8;

/** The ship's log along the bottom of the 3D view. */
export default function Ticker({ lines }: Props) {
  const shown = lines.slice(0, MAX_LINES);
  return (
    <section className="ticker" aria-label="Ship's log">
      <span className="ticker-label" aria-hidden="true">
        Log
      </span>
      {shown.length > 0 ? (
        <ol className="ticker-lines">
          {shown.map((line, i) => (
            <li key={`${i}-${line}`}>{line}</li>
          ))}
        </ol>
      ) : (
        <p className="ticker-quiet">No activity yet</p>
      )}
    </section>
  );
}
