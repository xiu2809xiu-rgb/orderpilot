import type { TFunction } from "i18next";
import type { DataTableColumn } from "@/components/common";
import { withTerms } from "@/components/common/Term";
import { formatDay } from "@/lib/format";
import { orderHref } from "../home/homeLinks";
import { FoldedFacts } from "./FoldedFacts";
import { HeldAtCell } from "./HeldAtCell";
import { orderBlocks } from "./orderBlocks";
import { foldedAt, type Fit } from "./orderFit";
import { OrderCell } from "./OrderCell";
import { AgeCell, DocsCell, StockCell, ValueCell } from "./OrderFigures";
import { ageInDays, isUntracked, type OrderRow } from "./orderRow";
import { StageCell } from "./StageCell";
import { shortSentence } from "./stockText";

interface ColumnContext {
  t: TFunction;
  /** Names a team: the tracker's owner role. */
  roleLabel: (role: NonNullable<OrderRow["ownerRole"]>) => string;
  /** `YYYY-MM-DD`, in Singapore. */
  today: string;
  /** The role may not see amounts, so the value column cannot sort by them. */
  valueHidden: boolean;
  /**
   * The Waiting on stock filter is on, so the Stock column shows until the
   * viewer chooses their own columns: a list of orders that wait on stock
   * should say what each is short of.
   */
  showStock?: boolean;
  /**
   * The Stock column is on screen right now, by the filter above or the
   * viewer's own choice of columns. The Stage cell leaves its own shortage
   * pill out while it is, so a figure is never said twice.
   */
  stockColumnShown?: boolean;
  /**
   * The Age column is on screen, by the viewer's own choice (it has no
   * filter of its own). The Stage cell leaves its own late flag out while
   * it is: the Age column says it instead, in the same amber warning chip
   * (StageCell.tsx's own comment), so a row never says it is late twice.
   */
  ageColumnShown?: boolean;
  /** How much of the table the window fits; wide when not said. */
  fit?: Fit;
  /** The tracker did not answer at all: every row's alerts read as not yet read. */
  trackerMissing?: boolean;
}

/**
 * The columns of the merged list, in one table. The record number leads and
 * cannot be hidden. Eight show by default: the order, the PO number, the
 * customer, the stage (with the age and, for a held order, why), the team
 * that holds it, the ship date, the value and the documents. The rest are
 * under Columns. Numbers and money sit on the right. The value cannot sort for
 * a role that may not see it: the order of hidden figures would give them away.
 */
export function orderColumns({
  t,
  roleLabel,
  today,
  valueHidden,
  showStock = false,
  stockColumnShown = showStock,
  ageColumnShown = false,
  fit = "dots",
  trackerMissing = false,
}: ColumnContext): DataTableColumn<OrderRow>[] {
  const day = (value: string | null) =>
    value ? formatDay(value) : t("cells.notSet");
  const folded = foldedAt(fit);
  const blocks = orderBlocks(fit);
  // The tracker has answered for this row only when it is not down and the
  // row is not one it never heard of (any order entered here): DocsCell's
  // `answered` prop, read the same way here and in FoldedFacts.tsx.
  const answered = (row: OrderRow) => !trackerMissing && !isUntracked(row);
  return [
    {
      id: "orderNo",
      header: t("columns.orderNo"),
      cell: (row) => {
        // The documents fact (a document to confirm, an exception count, or
        // No issues) moves up beside the number instead of down with the
        // rest, wherever it is folded: it is the Alerts column's one word,
        // read first rather than last.
        const movesUp = folded.includes("docs");
        const factIds = movesUp ? folded.filter((id) => id !== "docs") : folded;
        return (
          <OrderCell
            row={row}
            href={orderHref(row.orderNo)}
            alert={
              movesUp ? <DocsCell row={row} answered={answered(row)} /> : null
            }
            facts={
              factIds.length > 0 ? (
                <FoldedFacts
                  row={row}
                  ids={factIds}
                  roleLabel={roleLabel}
                  trackerMissing={trackerMissing}
                />
              ) : null
            }
          />
        );
      },
      placeholder: blocks.orderNo,
      exportValue: (row) => row.orderNo,
      sortable: true,
      hideable: false,
    },
    {
      id: "externalDocumentNo",
      header: t("columns.po"),
      headerContent: withTerms(t("columns.po")),
      cell: (row) => (
        <span className="numeral od-po">{row.externalDocumentNo}</span>
      ),
      exportValue: (row) => row.externalDocumentNo,
    },
    {
      id: "customerName",
      header: t("columns.customer"),
      cell: (row) => (
        <span className="od-customer">
          {/* The name is shortened to the column, so the full one is a tooltip. */}
          <span
            className="od-customer-name"
            title={row.customerName ?? row.customerNo}
          >
            {row.customerName ?? row.customerNo}
          </span>
          <span className="numeral od-customer-no">{row.customerNo}</span>
        </span>
      ),
      exportValue: (row) =>
        row.customerName
          ? `${row.customerNo} ${row.customerName}`
          : row.customerNo,
      sortable: true,
    },
    {
      id: "step",
      header: t("columns.stage"),
      cell: (row) => (
        <StageCell
          row={row}
          today={today}
          dots={fit === "dots"}
          hideShortage={stockColumnShown}
          hideLate={ageColumnShown}
        />
      ),
      placeholder: blocks.step,
      exportValue: (row) => row.status?.label ?? row.workflowStatus ?? "",
      sortable: true,
    },
    {
      // orderFit folds this one at every width now (OrdersTable.tsx), so its
      // header never actually draws: the term's meaning is said in words
      // instead, in the fact under the number (FoldedFacts' heldAtFact).
      // Not hideable, the same as the order number: a tick in the Columns
      // menu could not have turned a column on or off that is never drawn,
      // so it is not offered there, and the fact under the number, and the
      // export, carry it always.
      id: "heldAt",
      header: t("columns.heldAt"),
      cell: (row) => <HeldAtCell row={row} roleLabel={roleLabel} />,
      exportValue: (row) => (row.ownerRole ? roleLabel(row.ownerRole) : ""),
      hideable: false,
    },
    {
      id: "age",
      header: t("columns.age"),
      cell: (row) => <AgeCell row={row} today={today} />,
      exportValue: (row) =>
        row.overdue?.overdue
          ? `${String(ageInDays(row.orderDate, today))} (${row.overdue.reason ?? ""})`
          : String(ageInDays(row.orderDate, today)),
      kind: "number",
      // The stage cell shows the age; this column is for a person who wants it apart.
      defaultHidden: true,
    },
    {
      // Folded at every width too, the same as heldAt above: not offered in
      // the Columns menu, which could not turn on a column that never
      // draws. filters/SortField.tsx sorts by it without a header of its own.
      id: "shipmentDate",
      header: t("columns.shipDate"),
      cell: (row) => day(row.shipmentDate),
      exportValue: (row) => row.shipmentDate ?? "",
      sortable: true,
      kind: "date",
      hideable: false,
    },
    {
      id: "amount",
      header: t("columns.value"),
      // The right padding keeps the figure clear of the alerts column next
      // to it, which has its own left padding: neither crowds the other.
      cell: (row) => (
        <span className="block pr-5">
          <ValueCell row={row} />
        </span>
      ),
      // A file carries the currency, which the screen shows beside each figure.
      exportValue: (row) =>
        row.amount.value === null
          ? t("cells.hidden")
          : `${row.currencyCode} ${row.amount.value}`,
      kind: "money",
      sortable: !valueHidden,
    },
    {
      id: "docs",
      header: t("columns.documents"),
      // The left padding keeps the alerts clear of the value column before
      // it; see the amount column's own padding on its other side.
      cell: (row) => (
        <span className="block pl-4">
          <DocsCell row={row} answered={answered(row)} />
        </span>
      ),
      // An untracked row already has no exceptions and nothing to confirm
      // (joinOrders.ts's own fallbacks), so this needs no `answered` guard of
      // its own: it already exports empty for exactly that case.
      exportValue: (row) =>
        [
          row.toConfirm ? t("cells.toConfirm") : "",
          // The words of the screen: the row carries a count, not the kind.
          row.openExceptions > 0
            ? t("cells.exceptions", { count: row.openExceptions })
            : "",
        ]
          .filter(Boolean)
          .join("; "),
    },
    {
      id: "stock",
      header: t("columns.stock"),
      cell: (row) => <StockCell row={row} />,
      exportValue: (row) => shortSentence(row, t),
      defaultHidden: !showStock,
    },
    {
      id: "orderDate",
      header: t("columns.orderDate"),
      cell: (row) => day(row.orderDate),
      exportValue: (row) => row.orderDate,
      sortable: true,
      kind: "date",
      defaultHidden: true,
    },
    {
      id: "entry",
      header: t("columns.entry"),
      cell: (row) =>
        row.captureState
          ? t(`entry.${row.captureState}`)
          : t("cells.notEntered"),
      exportValue: (row) =>
        row.captureState ? t(`entry.${row.captureState}`) : "",
      sortable: true,
      defaultHidden: true,
    },
    {
      id: "source",
      header: t("columns.source"),
      cell: (row) => t(`source.${row.source}`),
      exportValue: (row) => t(`source.${row.source}`),
      defaultHidden: true,
    },
  ];
}
