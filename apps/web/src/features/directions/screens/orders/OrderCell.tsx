import type { ReactNode } from "react";
import { Link } from "react-router";
import { EntryChip } from "./EntryChip";
import type { OrderRow } from "./orderRow";

/**
 * The order's number, as a link to its page, and, for an order entered here,
 * its entry state. A sample carries no tag: nearly every order is one, and
 * the Source column and filter say so for anyone who needs it. The open
 * exceptions are not repeated here: the Alerts & next action column, at the
 * far right, is the one place a row's count is said, so a person reads it
 * once rather than twice. The number is never cut: a long one (an order
 * entered here is numbered by its date) keeps the first line, and its chips
 * move under it. In a narrow window `facts` holds the columns that had no
 * room, under the number.
 */
export function OrderCell({
  row,
  href,
  facts = null,
}: {
  row: OrderRow;
  href: string;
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
      </span>
      {facts}
    </span>
  );
}
