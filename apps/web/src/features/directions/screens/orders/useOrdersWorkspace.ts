import { useCallback, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useTablePrefs } from "@/components/common/data-table/useTablePrefs";
import { useRowSelection } from "@/components/list-page/useRowSelection";
import { todayInSingapore } from "@/lib/format";
import { clampPage } from "@/lib/paging";
import { tableStatusOf } from "@/lib/query-status";
import { useFirstWait } from "@/lib/useFirstWait";
import { useSessionStore } from "@/stores/session";
import { customersOf } from "./filters/CustomerFilter";
import { orderColumns } from "./orderColumns";
import { fitColumns, useFit } from "./orderFit";
import type { OrderRow } from "./orderRow";
import {
  countSources,
  countStages,
  countViews,
  filterOrders,
  sortOrders,
  type SortId,
} from "./ordersQuery";
import { SORT_COLUMN } from "./sortWords";
import {
  SORT_CHIP,
  useAppliedChips,
  type AppliedChip,
} from "./useAppliedChips";
import { TABLE_ID, useOrderColumns } from "./useOrderColumns";
import { useOrderRows } from "./useOrderRows";
import { useOrdersQuery } from "./useOrdersQuery";

const rowKey = (row: OrderRow) => row.orderNo;
const rowLabel = (row: OrderRow) => row.orderNo;

/**
 * Everything the Orders screen works out from the address and the API: the
 * rows in view and on the page, the counts of the views and stages, the
 * filters in words, the columns and the ticked rows. It is a hook so the
 * screen draws and this decides.
 */
export function useOrdersWorkspace() {
  const { t } = useTranslation("directions-orders");
  const { t: tc } = useTranslation("common");
  const { query: asked, change } = useOrdersQuery();
  const session = useSessionStore((state) => state.session);
  const who = useMemo(() => ({ role: session?.user.role }), [session]);
  // Needs me is the team's own orders, so a role with no tasks has no such
  // view, and an address that asks for it opens All: the tab, and the list.
  const showMine = session?.permissions.includes("tasks.complete") ?? false;
  const query = useMemo(
    () =>
      asked.view === "mine" && !showMine
        ? { ...asked, view: "all" as const }
        : asked,
    [asked, showMine],
  );
  const data = useOrderRows();
  const today = todayInSingapore();

  const valueHidden = data.rows[0]?.amount.masked ?? false;
  const fit = useFit();
  // Read once, so the Stage cell and the table's own column settings share
  // the one set of hidden columns: the Stage cell leaves its shortage pill
  // out while the Stock column is already on screen, by the filter or by the
  // viewer's own choice, so a figure is never said twice; the same for the
  // late flag, against the viewer's own choice to show the Age column (it
  // has no filter of its own, so there is no second default to fall back
  // on, unlike Stock's).
  const columnPrefs = useTablePrefs(TABLE_ID);
  const stockColumnShown = columnPrefs.hidden
    ? !columnPrefs.hidden.includes("stock")
    : query.stock;
  const ageColumnShown = columnPrefs.hidden
    ? !columnPrefs.hidden.includes("age")
    : false;
  const columns = useMemo(
    () =>
      orderColumns({
        t,
        roleLabel: (role) => tc(`roles.${role}`),
        today,
        valueHidden,
        showStock: query.stock,
        stockColumnShown,
        ageColumnShown,
        fit,
        trackerMissing: data.trackerMissing,
      }),
    [
      t,
      tc,
      today,
      valueHidden,
      query.stock,
      stockColumnShown,
      ageColumnShown,
      fit,
      data.trackerMissing,
    ],
  );
  const table = useOrderColumns(columns, columnPrefs);
  // What the window has room for. The Columns control and the export still
  // work from the viewer's own choice, so a file does not depend on the window.
  const fitted = useMemo(
    () => fitColumns(table.shown, fit),
    [table.shown, fit],
  );
  // A role that may not see values cannot sort by them, whatever the address says.
  const sort = valueHidden && query.sort?.id === "amount" ? null : query.sort;

  const filtered = useMemo(
    () => sortOrders(filterOrders(data.rows, query, who), sort),
    [data.rows, query, who, sort],
  );
  const counts = useMemo(
    () => countViews(data.rows, query, who),
    [data.rows, query, who],
  );
  const stageCounts = useMemo(
    () => countStages(data.rows, query, who),
    [data.rows, query, who],
  );
  const customers = useMemo(() => customersOf(data.rows), [data.rows]);
  const chips = useAppliedChips(query, customers);
  // The arrow in a column's heading says that the list is sorted by it. The
  // ship date never has a heading, the board has none, and on a phone only the
  // order's own is left: there a pill beside the filters says it.
  const headed =
    query.view !== "stage" &&
    fitted.some((column) => column.id === sort?.id) &&
    (fit !== "tiny" || sort?.id === "orderNo");
  const sortedBy = sort && !headed ? t(SORT_COLUMN[sort.id]) : null;
  const sortChip: AppliedChip | null = sortedBy
    ? {
        id: SORT_CHIP,
        label: t("applied.sort", { column: sortedBy }),
        remove: t("applied.unsort", { column: sortedBy }),
        clear: { sort: null },
      }
    : null;

  // A page number past the end (`?page=99`) opens the last page, and the
  // address is rewritten so that a reload stays there. It waits for the list:
  // before the rows arrive there is no end to measure against.
  // It also waits for what puts the rows in order, so the list comes in one
  // piece and no row moves under a hand. Only the first time: a question that
  // has failed is asked again now and then, and must not take the rows away.
  const listed = tableStatusOf(data.orders);
  const settling = useFirstWait(data.settling);
  const status = listed === "ready" && settling ? "loading" : listed;
  const ready = status === "ready";
  const page = ready
    ? clampPage(query.page, filtered.length, query.pageSize)
    : query.page;
  useEffect(() => {
    if (ready && page !== query.page) change({ page });
  }, [ready, page, query.page, change]);
  const start = (page - 1) * query.pageSize;
  const pageRows = filtered.slice(start, start + query.pageSize);
  const selection = useRowSelection(pageRows, rowKey, rowLabel);

  const onSort = useCallback(
    (id: SortId) => {
      const current = sort?.id === id ? sort : null;
      change({
        sort:
          current?.direction === "desc"
            ? null
            : { id, direction: current ? "desc" : "asc" },
      });
    },
    [sort, change],
  );

  return {
    query,
    change,
    data,
    status,
    /** The page in view: the address's page, or the last one when it names one past the end. */
    page,
    table,
    fit,
    fitted,
    sort,
    onSort,
    valueHidden,
    filtered,
    pageRows,
    counts,
    stageCounts,
    customers,
    chips,
    sortChip,
    selection,
    showMine,
    /** What the filters show: the stored orders, and the samples apart. */
    shown: countSources(filtered),
    /** Past due, over every order, for the line under the title. */
    late: countSources(
      data.rows.filter((row) => row.overdue?.overdue === true),
    ),
  };
}

export type OrdersWorkspace = ReturnType<typeof useOrdersWorkspace>;
