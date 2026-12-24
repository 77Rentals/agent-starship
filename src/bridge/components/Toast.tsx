import { useEffect, useLayoutEffect, useRef } from "react";

export type ToastItem = { id: number; text: string };

/**
 * Short notes over the ship, newest on top. A click closes one. The live region is always
 * there, even empty, so screen readers announce the first toast too. If the focused toast
 * goes away, focus moves to the next one, or back to where it was before the toasts.
 */
export default function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  const region = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<number, HTMLButtonElement>());
  const focused = useRef<number | null>(null);
  const before = useRef<HTMLElement | null>(null);
  const shown = useRef<ToastItem[]>(items);

  // The last thing focused outside the toasts, to return to.
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && !region.current?.contains(e.target)) before.current = e.target;
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = items;
    const id = focused.current;
    if (id === null || items.some((t) => t.id === id)) return;
    focused.current = null;
    if (region.current?.contains(document.activeElement)) return;
    const at = was.findIndex((t) => t.id === id);
    const next = items.length ? items[Math.min(Math.max(at, 0), items.length - 1)] : null;
    const target = next ? buttons.current.get(next.id) : before.current?.isConnected ? before.current : null;
    target?.focus();
  }, [items]);

  return (
    <div
      ref={region}
      className="bridge-toasts"
      role="status"
      aria-live="polite"
      aria-atomic="false"
      aria-label="Mission updates"
    >
      {items.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            if (el) buttons.current.set(t.id, el);
            else buttons.current.delete(t.id);
          }}
          type="button"
          className="bridge-toast"
          title="Dismiss"
          onClick={() => onDismiss(t.id)}
          onFocus={() => {
            focused.current = t.id;
          }}
          onBlur={() => {
            if (focused.current === t.id) focused.current = null;
          }}
        >
          {t.text}
        </button>
      ))}
    </div>
  );
}
