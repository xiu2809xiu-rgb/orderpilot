import type { ReactNode } from "react";
import { Link } from "react-router";
import { EntryChip } from "./EntryChip";
import type { OrderRow } from "./orderRow";

/**
 * The order's number, as a link to its page, and, for an order entered here,
 * its entry state. A sample carries no tag: nearly every order is one, and
 * the Source column and filter say so for anyone who needs it. The Alerts &
 * next action column's one word (a document to confirm, an exception count,
 * or No issues) is said once: at the far right, when that column is on
 * screen, or, when the window has folded it away, here instead (`alert`,
 * from orderColumns.tsx), beside the number rather than lost two lines
 * further down with the rest of the folded facts. The number is never cut:
 * a long one (an order entered here is numbered by its date) keeps the
 * first line, and its chips move under it. In a narrow window `facts`
 * holds the rest of the columns that had no room, under the number.
 */
export function OrderCell({
  row,
  href,
  alert = null,
  facts = null,
}: {
  row: OrderRow;
  href: string;
  alert?: ReactNode;
  facts?: ReactNode;
}) {
  return (
    <span className="od-order-cell">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Link
          to={href}
          className="od-order-no numeral text-foreground underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {row.orderNo}
        </Link>
        {row.source === "stored" && row.captureState ? (
          <EntryChip state={row.captureState} />
        ) : null}
        {alert}
      </span>
      {facts}
    </span>
  );
}
