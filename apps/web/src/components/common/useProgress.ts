import { useEffect, useState } from "react";

/** What a button that stores or sends something shows of it. */
export type Progress = "idle" | "working" | "done";

/** The tick draws itself in a fifth of a second, and stands for the rest. */
const DONE_MS = 1_200;

/**
 * "working" while it runs, and "done" for a moment once it has ended well. When
 * it `failed` there is no tick: whoever started it says what went wrong.
 */
export function useProgress(working: boolean, failed = false): Progress {
  const [was, setWas] = useState(working);
  const [done, setDone] = useState(false);
  if (was !== working) {
    // While drawing, so no frame in between shows the button at rest.
    setWas(working);
    setDone(!working && !failed);
  }

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => {
      setDone(false);
    }, DONE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [done]);

  if (working) return "working";
  return done && !failed ? "done" : "idle";
}
