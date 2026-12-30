import { Clock, FileQuestion, PackageMinus, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatQuantity } from "@/lib/format";
import { StatusChip } from "@/components/kit/StatusChip";
import { Amount } from "./Amount";
import { shortSentence } from "./stockText";
import { ageInDays, isOverHere, type OrderRow } from "./orderRow";

/**
 * How old the order is in days, with a chip when the tracker says it is
 * past due. The chip is a warning, not a destructive one, the same colour
 * the Stage cell's own late flag moves here as (StageCell.tsx's own
 * comment): red stays for the Alerts column's exceptions, so a row this
 * column and an open exception both apply to still shows only one red chip.
 */
export function AgeCell({ row, today }: { row: OrderRow; today: string }) {
  const { t } = useTranslation("directions-orders");
  const days = ageInDays(row.orderDate, today);
  const late = row.overdue?.overdue === true ? row.overdue : null;
  return (
    <span className="od-age">
      <span className="numeral">{t("cells.days", { count: days })}</span>
      {late ? (
        <StatusChip kind="warning" icon={Clock}>
          {t("cells.late", { count: late.daysOverdue })}
        </StatusChip>
      ) : null}
    </span>
  );
}

/** The order's value in its currency, or a mask with the reason the role may not see it. */
export function ValueCell({ row }: { row: OrderRow }) {
  return <Amount field={row.amount} currency={row.currencyCode} />;
}

/**
 * What the order is short of: a chip with the quantity, and under it the first
 * item and how many more are short, in words a keyboard or a phone can read
 * (a tooltip alone would not reach them). The sentence in full is the
 * tooltip and the export. An order that is over is not covered: it needs none.
 */
export function StockCell({ row }: { row: OrderRow }) {
  const { t } = useTranslation("directions-orders");
  const gap = row.shortage;
  if (!gap) {
    return (
      <span className="text-muted-foreground">
        {t(isOverHere(row) ? "cells.notNeeded" : "cells.covered")}
      </span>
    );
  }
  return (
    <span className="od-stock" title={shortSentence(row, t)}>
      <StatusChip kind="warning" icon={PackageMinus}>
        {t("cells.short", { quantity: formatQuantity(gap.shortBy) })}
      </StatusChip>
      <span className="od-stock-item numeral fs-12 text-muted-foreground">
        {row.shortageCount > 1
          ? t("cells.shortItems", {
              itemNo: gap.itemNo,
              count: row.shortageCount - 1,
            })
          : gap.itemNo}
      </span>
    </span>
  );
}

/**
 * Alerts: the one place a row's alerts are said, so a person reads each at
 * most once, never beside the order number or under the stage too. It says
 * only what the data says: a document waits for a person to confirm it, or
 * the order has open exceptions. The row carries the count of its
 * exceptions, not what each one is, so the chip says "exception": a late
 * bill of lading and a packing list that differs from the PO are both that,
 * and "Differs" would be wrong for the first. The order page lists each
 * exception by name. With neither, the row has nothing waiting on a person,
 * but only when the tracker has actually said so: an order entered here that
 * the tracker never heard of, or every row while the tracker itself is down,
 * reads as not yet read, a dash, rather than the false all-clear "No
 * issues" (`answered`, worked out by the caller: orderColumns.tsx and
 * FoldedFacts.tsx both read `isUntracked` and the tracker's own
 * `trackerMissing` the same way). An early order, such as one still short on
 * stock, has not reached the documents this column watches yet, so a known
 * answer of nothing is said in quiet words, not a green pill: a pill of its
 * own colour would read as a result, and there is none yet to report. The
 * muted text also keeps the actionable pills (an exception, a document to
 * confirm) the only colour on the column. An order that is late or short on
 * stock says so under its stage, so here it says nothing: "No issues" would
 * deny it.
 */
export function DocsCell({
  row,
  answered = true,
}: {
  row: OrderRow;
  /** False when the tracker has not said, for this row or at all (isUntracked, trackerMissing). */
  answered?: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  if (!answered) {
    return (
      <span
        className="font-medium text-muted-foreground"
        aria-label={t("cells.notReadDetail")}
        title={t("cells.notReadDetail")}
      >
        {t("cells.notRead")}
      </span>
    );
  }
  if (!row.toConfirm && row.openExceptions === 0) {
    if (row.overdue?.overdue || row.shortage) return null;
    return (
      <span className="font-medium text-muted-foreground">
        {t("cells.noIssues")}
      </span>
    );
  }
  return (
    <span className="od-docs-cell">
      {row.toConfirm ? (
        <StatusChip kind="info" icon={FileQuestion}>
          {t("cells.toConfirm")}
        </StatusChip>
      ) : null}
      {row.openExceptions > 0 ? (
        <StatusChip kind="destructive" icon={TriangleAlert}>
          {t("cells.exceptions", { count: row.openExceptions })}
        </StatusChip>
      ) : null}
    </span>
  );
}
