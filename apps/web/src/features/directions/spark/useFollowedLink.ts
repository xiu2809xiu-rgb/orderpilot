import { useCallback, useRef } from "react";

/** Below this width the panel covers the whole page (spark.css). */
const PHONE = "(max-width: 39.99rem)";

/**
 * What the panel does when a link in an answer is followed. The page moves and
 * Spark stays open beside it. Maximised, the panel is restored so the record
 * can be seen. Where the panel covers the page (a phone) it would hide the
 * record, so it closes and the conversation stays: the Spark button brings it
 * back. `stayWithPage` tells the panel's close that focus is to stay with the
 * page, once, instead of returning to the Spark button.
 */
export function useFollowedLink(
  setMaximised: (maximised: boolean) => void,
  close: () => void,
) {
  const left = useRef(false);
  const navigated = useCallback(() => {
    setMaximised(false);
    if (window.matchMedia(PHONE).matches) {
      left.current = true;
      close();
    }
  }, [setMaximised, close]);
  const stayWithPage = useCallback(() => {
    const was = left.current;
    left.current = false;
    return was;
  }, []);
  return { navigated, stayWithPage };
}
