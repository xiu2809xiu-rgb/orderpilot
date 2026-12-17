import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/components/kit/env";

/** Milliseconds between steps of the stream, and how many words each step adds. */
const STEP_MS = 38;
const WORDS_PER_STEP = 2;

/**
 * How many of an answer's `total` words show: a couple more every step while
 * `active`, then `onDone` once. A word is a run of non-space characters in a
 * text of the parsed answer (sparkMarkdown.countWords), so the marks of the
 * markdown never count and never show. Under reduced motion all of them are
 * there at once. When the turn is already over (`active` false and `settled`
 * true) it shows everything.
 */
export function useWordCount(
  total: number,
  active: boolean,
  settled: boolean,
  onDone: () => void,
): number {
  const [count, setCount] = useState(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (!active) return;
    if (prefersReducedMotion()) {
      setCount(total);
      done.current();
      return;
    }
    let shown = 0;
    const timer = window.setInterval(() => {
      shown = Math.min(total, shown + WORDS_PER_STEP);
      setCount(shown);
      if (shown >= total) {
        window.clearInterval(timer);
        done.current();
      }
    }, STEP_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [active, total]);

  return settled ? total : count;
}
