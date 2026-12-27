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
import type { Fit } from "./orderFit";
import { OrderRowMenu } from "./OrderRowMenu";
import { TOUCH, tableWidth, widthOf } from "./orderWidths";
import type { OrderRow } from "./orderRow";
import type { Sort, SortId } from "./ordersQuery";

/**
 * The one table. It is the app's own table head and body: its states (loading
 * rows that do not pulse, the error with its trace id and Retry, nothing
 * found with a way back), its sticky heading and its row checkboxes. A click
 * on a row opens the side panel; the number in the first column is the link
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
  const columnIds = columns.map((column) => column.id);
  const widths = ["select", ...columnIds, "actions"];
  const total = tableWidth(columnIds, fit, touch);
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
            <col key={id} style={{ width: widthOf(id, fit, touch) }} />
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
