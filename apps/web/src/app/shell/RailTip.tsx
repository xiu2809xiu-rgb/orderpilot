import { Suspense, lazy, type ReactElement, type ReactNode } from "react";

// The tooltip code is wanted only once the panel is a rail, so it is a chunk of
// its own and the entry bundle does not carry it.
const RailTipBody = lazy(() => import("./RailTipBody"));

/**
 * In the 64 px rail a row shows only its icon, so its name moves into a
 * tooltip. With the panel open the row is given back as it is, except that a
 * button with no text of its own (the settings gear) asks for `show` always.
 * Until the tooltip's code arrives the row is shown without one.
 */
export function RailTip({
  show,
  tip,
  side,
  children,
}: {
  show: boolean;
  tip: ReactNode;
  /** Where the tooltip opens; the rail's rows open it to the right. */
  side?: "right" | "top";
  children: ReactElement;
}) {
  if (!show) return children;
  return (
    <Suspense fallback={children}>
      <RailTipBody tip={tip} side={side}>
        {children}
      </RailTipBody>
    </Suspense>
  );
}
