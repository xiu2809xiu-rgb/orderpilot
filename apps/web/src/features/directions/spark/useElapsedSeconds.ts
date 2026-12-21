import { useEffect, useState } from "react";

/**
 * Whole seconds since `startedAt` (a `performance.now()` reading), counted
 * while `active`. The tick is once a second, which is a count and not a
 * motion, so reduced motion does not stop it.
 */
export function useElapsedSeconds(active: boolean, startedAt: number): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) return;
    setNow(performance.now());
    const timer = window.setInterval(() => {
      setNow(performance.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [active]);
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}
