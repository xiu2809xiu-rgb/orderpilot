import type { SortId } from "./ordersQuery";

/** The words' key of the column each sortable field is known by. */
export const SORT_COLUMN: Readonly<Record<SortId, string>> = {
  orderNo: "columns.orderNo",
  customerName: "columns.customer",
  orderDate: "columns.orderDate",
  shipmentDate: "columns.shipDate",
  amount: "columns.value",
  step: "columns.stage",
  entry: "columns.entry",
};
