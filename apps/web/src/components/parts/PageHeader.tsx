import type { ReactNode } from "react";
import { formatLongDay } from "@/lib/format";
import { opticalStyle } from "@/lib/opticalEdge";

/**
 * The head of every screen: its title, today's date as the line of context, and
 * a short intro. The title is gradient text.
 */
export function PageHeader({
  title,
  intro,
  meta,
  actions,
  showDate = true,
}: {
  title: string;
  intro?: string;
  /** A badge beside the title, such as a clickable past-due count. */
  meta?: ReactNode;
  /** Today's date under the title. A screen that is a form rather than a report leaves it out. */
  showDate?: boolean;
  /** Buttons that belong to the whole screen, to the right of the title. */
  actions?: ReactNode;
}) {
  return (
    <header className="dx-page-head">
      <span className="ph-title-row flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="dx-title optical-start" style={opticalStyle(title)}>
          {title}
        </h1>
        {meta}
      </span>
      {showDate ? (
        <p className="dx-title-context">{formatLongDay(new Date())}</p>
      ) : null}
      {intro ? (
        <p className="dx-page-intro fs-14 max-w-prose">{intro}</p>
      ) : null}
      {actions ? <div className="dx-page-actions">{actions}</div> : null}
    </header>
  );
}
