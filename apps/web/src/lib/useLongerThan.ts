import { useEffect, useState } from "react";

/**
 * True once `on` has been true for `ms`, and false again as soon as it is not.
 * For what should be seen only when something takes a while: shown at once, it
 * would flash past whenever the answer is quick.
 */
export function useLongerThan(on: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  // While drawing, so the next wait starts from the beginning.
  if (!on && long) setLong(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => {
      setLong(true);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [on, ms]);
  return on && long;
}
