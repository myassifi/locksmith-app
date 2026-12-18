import { useEffect, useRef, useState } from 'react';

/**
 * A count that rolls when it changes, like a parts-counter wheel: the old figure leaves
 * upward and the new one arrives from below. Only plays on a change, never on first render.
 * Under reduced motion the CSS swaps the roll for a plain fade (see index.css).
 */
export function RollingNumber({ value, className }: { value: number | string; className?: string }) {
  const [current, setCurrent] = useState(value);
  const [previous, setPrevious] = useState<number | string | null>(null);
  const [tick, setTick] = useState(0);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (value === current) return;
    setPrevious(current);
    setCurrent(value);
    setTick((t) => t + 1);
    const done = window.setTimeout(() => setPrevious(null), 320);
    return () => window.clearTimeout(done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <span className={`relative inline-grid overflow-hidden align-bottom tabular-nums ${className ?? ''}`}>
      {/* Screen readers hear the value once, not both figures. */}
      <span key={`in-${tick}`} className={`[grid-area:1/1] ${tick ? 'motion-roll-in animate-roll-in' : ''}`}>
        {current}
      </span>
      {previous !== null && (
        <span key={`out-${tick}`} aria-hidden className="motion-roll-out animate-roll-out [grid-area:1/1]">
          {previous}
        </span>
      )}
    </span>
  );
}
