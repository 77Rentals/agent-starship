type Props = {
  /** Formatted log lines, newest first. */
  log: string[];
  /** Shown across the screen when the ship has gone quiet. */
  offlineText?: string;
};

const MAX_LINES = 6;

/** The big screen: a slow starfield with the latest activity over it. */
export default function Viewscreen({ log, offlineText }: Props) {
  const lines = log.slice(0, MAX_LINES);
  return (
    <section className="viewscreen" aria-label="Viewscreen" data-offline={offlineText ? "true" : undefined}>
      <div className="viewscreen-space" aria-hidden="true">
        <div className="viewscreen-stars viewscreen-stars-far" />
        <div className="viewscreen-stars viewscreen-stars-near" />
        <div className="viewscreen-planet" />
      </div>
      {offlineText && (
        <p className="viewscreen-offline" role="status">
          {offlineText}
        </p>
      )}
      {lines.length > 0 ? (
        <ol className="viewscreen-log">
          {lines.map((line, i) => (
            <li key={`${i}-${line}`}>{line}</li>
          ))}
        </ol>
      ) : (
        <p className="viewscreen-quiet">No activity yet</p>
      )}
    </section>
  );
}
