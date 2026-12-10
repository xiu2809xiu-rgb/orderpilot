import { useTranslation } from "react-i18next";
import type {
  DataTableColumn,
  TableSelection,
  TableSort,
} from "@/components/common";
import { ScrollRegion } from "@/components/common";
import { DataTableBody } from "@/components/common/data-table/DataTableBody";
import type { TableStatus } from "@/components/common/data-table/DataTableBody";
import { DataTableHead } from "@/components/common/data-table/DataTableHead";
import { Table } from "@/components/ui/table";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { orderHref } from "../home/homeLinks";
import { foldedAt, type Fit } from "./orderFit";
import { OrderRowMenu } from "./OrderRowMenu";
import type { OrderRow } from "./orderRow";
import type { Sort, SortId } from "./ordersQuery";

/**
 * Widths in pixels. Each width is the widest content of its column plus a
 * little padding, and a few pixels to spare, because text is a pixel or two
 * wider in Chromium on Linux than on Windows. The whole table scrolls as one
 * (orders.css turns off the shared table's usual pinned first column), so a
 * width with no spare to lose would clip the order column's own short
 * number ("SO-0024"), not bleed into the PO number beside it. A number
 * entered here is longer ("SO-20261115-0012") and wraps at its own hyphens
 * rather than widen every row to fit a case most rows do not have. The PO
 * number "PO-BD-4317" is 94 px; the alerts cell holds the "1 exception"
 * chip (120 px), with its own left padding so the amount beside it is never
 * jammed against it. The stage column is wide enough for an ordinary
 * status ("Proforma invoice to send") on the one line; Spectra's rare
 * longest words ("Packing list differs from the PO") wrap to a second line
 * rather than widen every row's gap before Held at to fit a case most rows
 * do not have. The held-at column is wide enough for the longest role name
 * ("Management approver") on its own one line. The customer column is wide
 * enough to hold a full company name without cutting it mid-word: a name longer than
 * that wraps onto a second line instead, and its customer number sits
 * under it; the full name is still its tooltip. A narrower window leaves
 * columns out (`orderFit`), so the table needs no sideways scroll under
 * 1366 px; a wider window shares out what is left, and the extra room the
 * stage and customer columns now take scrolls sideways rather than squeeze
 * the others.
 */
const WIDTH: Readonly<Record<string, number>> = {
  select: 32,
  orderNo: 108,
  externalDocumentNo: 106,
  customerName: 196,
  step: 250,
  heldAt: 172,
  age: 92,
  shipmentDate: 96,
  amount: 136,
  docs: 144,
  stock: 132,
  orderDate: 100,
  entry: 96,
  source: 100,
  actions: 42,
};

/** With facts under the number the column is a little wider, so a PO number or a value does not wrap to a word a line. */
const ORDER_WITH_FACTS = 132;

/**
 * On a touch screen the checkbox and the row menu are 44 px buttons, and
 * orders.css drops their cells' padding and pins the order column 44 px from
 * the edge to match. Their columns must be that wide too, or the cells clip
 * the buttons and the pinned order cell slides over the customer cell; the
 * row menu's column also holds its share of the 1 px border before it. The
 * customer column gives up the difference, so the default columns still fit
 * 1440 px.
 */
const TOUCH = "(pointer: coarse)";
const TOUCH_WIDTH: Readonly<Record<string, number>> = {
  select: 44,
  customerName: 188,
  actions: 45,
};

/**
 * The one table. It is the app's own table head and body: its states (loading
 * rows that do not pulse, the error with its trace id and Retry, nothing
 * found with a way back), its sticky heading and its row checkboxes. A click
 * on a row opens the side peek; the number in the first column is the link
 * that opens the order. Nothing in it animates while it is in use.
 */
export function OrdersTable({
  columns,
  fit,
  rows,
  status,
  error,
  filtered,
  sort,
  selection,
  peeked,
  onSort,
  onPeek,
  onRetry,
  onClearFilters,
}: {
  columns: readonly DataTableColumn<OrderRow>[];
  fit: Fit;
  rows: readonly OrderRow[];
  status: TableStatus;
  error: unknown;
  filtered: boolean;
  sort: Sort | null;
  selection: TableSelection<OrderRow>;
  peeked: string | null;
  onSort: (id: SortId) => void;
  onPeek: (orderNo: string) => void;
  onRetry: () => void;
  onClearFilters: () => void;
}) {
  const { t } = useTranslation("directions-orders");
  const tableSort: TableSort | null = sort
    ? { columnId: sort.id, direction: sort.direction }
    : null;
  const touch = useMediaQuery(TOUCH);
  const widthOf = (id: string) =>
    id === "orderNo" && foldedAt(fit).length > 0
      ? ORDER_WITH_FACTS
      : ((touch ? TOUCH_WIDTH[id] : undefined) ?? WIDTH[id] ?? 120);
  const widths = ["select", ...columns.map((column) => column.id), "actions"];
  const total = widths.reduce((sum, id) => sum + widthOf(id), 0);
  return (
    <ScrollRegion label={t("table.region")} className="od-scroll">
      <Table
        className="od-table"
        aria-busy={status === "loading"}
        // The stage cell shows the age itself, unless the age has its own column.
        data-age-column={columns.some((c) => c.id === "age") || undefined}
        style={{ minWidth: total }}
      >
        <caption className="sr-only">{t("table.caption")}</caption>
        <colgroup>
          {widths.map((id) => (
            <col key={id} style={{ width: widthOf(id) }} />
          ))}
        </colgroup>
        <DataTableHead
          columns={columns}
          sort={tableSort}
          onSort={(id) => {
            onSort(id as SortId);
          }}
          selection={selection}
          rowActions={{ header: t("table.actions"), cell: () => null }}
        />
        <DataTableBody
          columns={columns}
          rows={rows}
          rowKey={(row) => row.orderNo}
          status={status}
          pageSize={25}
          error={error}
          onRetry={onRetry}
          empty={{
            title: t("empty.title"),
            description: t("empty.description"),
          }}
          filtered={filtered}
          onClearFilters={onClearFilters}
          selection={selection}
          onRowClick={(row) => {
            onPeek(row.orderNo);
          }}
          rowActions={{
            header: t("table.actions"),
            cell: (row) => (
              <OrderRowMenu
                orderNo={row.orderNo}
                href={orderHref(row.orderNo)}
                onPeek={() => {
                  onPeek(row.orderNo);
                }}
              />
            ),
          }}
        />
      </Table>
      <span className="sr-only" aria-live="polite">
        {peeked ? t("table.peeking", { order: peeked }) : ""}
      </span>
    </ScrollRegion>
  );
}
