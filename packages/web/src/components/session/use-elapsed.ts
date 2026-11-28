import { useEffect, useState } from "react";

/**
 * Milliseconds since the session started. Uses the server timestamps so the
 * timer matches the duration the evaluator sees. Stops once the session ended.
 */
export function useElapsed(startedAt: number, endedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (endedAt !== null) {
      return;
    }

    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [endedAt]);

  return Math.max(0, (endedAt ?? now) - startedAt);
}
