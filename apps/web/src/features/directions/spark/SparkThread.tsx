import { memo, useCallback, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SparkTurnView } from "./SparkTurnView";
import type { Turn } from "./sparkTurns";
import { useStayAtEnd } from "./useStayAtEnd";

interface SparkThreadProps {
  turns: readonly Turn[];
  /** The panel's scrolling region: the thread moves inside it and nothing else. */
  scroller: RefObject<HTMLElement | null>;
  onRetry: (id: number) => void;
}

/**
 * The conversation. The scrolling region stays at the end of it while the
 * newest answer is written in and its parts appear, until the start of that
 * answer would leave the view or the person scrolls up; a new question brings
 * it back. Memoised: typing in the input must not redraw it.
 */
export const SparkThread = memo(function SparkThread({
  turns,
  scroller,
  onRetry,
}: SparkThreadProps) {
  const { t } = useTranslation("directions-spark");
  const list = useRef<HTMLOListElement>(null);
  // The newest turn is the last item; its answer carries the marker.
  const newest = useCallback(
    () =>
      list.current?.lastElementChild?.querySelector<HTMLElement>(
        "[data-spark-answer]",
      ) ?? null,
    [],
  );
  useStayAtEnd(scroller, list, turns.length, newest);
  return (
    <ol
      ref={list}
      aria-label={t("thread.label")}
      className="flex flex-col gap-6"
    >
      {turns.map((turn, index) => (
        <SparkTurnView
          key={turn.id}
          turn={turn}
          newest={index === turns.length - 1}
          onRetry={onRetry}
        />
      ))}
    </ol>
  );
});
