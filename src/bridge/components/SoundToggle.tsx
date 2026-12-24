type Props = {
  on: boolean;
  /**
   * On, but the browser has not let the audio start: a stored preference before the first click,
   * tap or key press, or a start it refused. Pressing the button then starts the sound.
   */
  hint: boolean;
  onToggle: () => void;
};

/**
 * The speaker button for the ship's ambient sound, with a small hint while the browser holds the
 * audio back (no gesture yet, or a start it blocked).
 */
export default function SoundToggle({ on, hint, onToggle }: Props) {
  const coarse = hint && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return (
    <span className="bar-sound-wrap">
      <button
        type="button"
        className="bar-sound"
        aria-pressed={on}
        aria-label="Ship sound"
        aria-describedby={hint ? "bar-sound-hint" : undefined}
        onClick={onToggle}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
          <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
          {on ? (
            <path
              d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.7 7.7 0 0 1 0 11"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          ) : (
            <path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          )}
        </svg>
      </button>
      {hint && (
        <span id="bar-sound-hint" className="bar-readout bar-sound-hint">
          {coarse ? "Tap to start" : "Click to start"}
        </span>
      )}
    </span>
  );
}
