import { Suspense, lazy, useRef, type ReactNode } from "react";
import { useHoverTip } from "@/components/common/useHoverTip";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

// The tip is the one the top bar's Upload and Spark buttons use, and like it
// is a chunk of its own, so the entry bundle does not carry it.
const HintTipBody = lazy(() => import("@/app/shell/HintTipBody"));

const TOUCH = "(pointer: coarse)";
/** Room for the tip at the end of a button. */
const WIDE = "(min-width: 64rem)";

/**
 * Shows what a task button does, and does not do, as a tip on hover and on
 * keyboard focus: the line a screen reader already hears as the button's
 * description, so a sighted person is told too. The button keeps that
 * description as it is; this adds the tip beside it and nothing to the
 * description, so a screen reader hears the line once. The wrapper is the
 * button's own box (it takes the button's width classes), and the tip is an
 * overlay, so the row's layout does not change. A touch screen has no hover and
 * its first tap does the task, so it gets no tip.
 */
export function TaskTip({
  hint,
  enabled = true,
  beside = false,
  className,
  children,
}: {
  hint: string;
  /** False for a button with no line of its own: it is left as it is. */
  enabled?: boolean;
  /**
   * The tip stands at the end of the button, not under it, where the window has
   * room. Home asks for it: the next task's button appears under the pointer
   * that finished one, and a tip below it would hide the lines that follow.
   */
  beside?: boolean;
  className?: string;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <TipBox hint={hint} beside={beside} className={className}>
      {children}
    </TipBox>
  );
}

// Its own component so the hover and focus listeners are attached by an effect
// that runs where the wrapper exists. One TaskTip instance can go from not
// enabled to enabled (the order page keeps one across tasks), and a hook in
// TaskTip itself would have run its effect while there was no wrapper to
// listen on, and never again.
function TipBox({
  hint,
  beside,
  className,
  children,
}: {
  hint: string;
  beside: boolean;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const tip = useHoverTip(box, { aroundAButton: true });
  const touch = useMediaQuery(TOUCH);
  const wide = useMediaQuery(WIDE);
  return (
    <span ref={box} className={cn("relative inline-flex", className)}>
      {children}
      {touch ? null : (
        <Suspense fallback={null}>
          <HintTipBody
            hint={hint}
            side={beside && wide ? "right" : "bottom"}
            open={tip.open}
            onOpenChange={(open) => {
              if (!open) tip.close();
            }}
            onPointerEnter={tip.enter}
            onPointerLeave={tip.leave}
          />
        </Suspense>
      )}
    </span>
  );
}
