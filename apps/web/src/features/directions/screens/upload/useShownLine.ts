import { useCallback, useState } from "react";

/** The one line of text that somebody asked to see on the page. */
export interface ShownLine {
  readonly segmentId: string;
  /** Its box has still to be brought into view: only once per ask, so that a person who scrolls away or turns the page is left alone. */
  readonly reveal: boolean;
}

/**
 * "Show on the page": the box of one line, drawn on its page until another is
 * asked for, and brought into view once it exists, which is when its page is
 * drawn. Asking for the same line again brings it into view again.
 */
export function useShownLine() {
  const [line, setLine] = useState<ShownLine | null>(null);
  const show = useCallback((segmentId: string | null) => {
    setLine(segmentId === null ? null : { segmentId, reveal: true });
  }, []);
  const revealed = useCallback(() => {
    setLine((now) => now && { ...now, reveal: false });
  }, []);
  return { line, show, revealed };
}
