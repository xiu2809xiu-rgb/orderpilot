import { TASK_KINDS, type TaskKind } from "@orderpilot/shared";

/**
 * What a task's amount is built from, by kind (#382). An SPR task carries its
 * SPR's amount, a quantity times the item's cost, so it is a cost. Every
 * other task carries an order's value or a payment, built from the selling
 * price. Each kind must say which, so a new kind cannot fall to the wrong
 * rule by being left out.
 */
export const TASK_AMOUNT_BASIS: Readonly<Record<TaskKind, "cost" | "price">> = {
  REVIEW_FIELDS: "price",
  CHECK_STOCK: "price",
  REQUEST_PO_REVISION: "price",
  RAISE_SPR: "cost",
  ROUTE_SPR: "cost",
  APPROVE_SPR: "cost",
  HAND_BACK_SPR: "cost",
  PLACE_VENDOR_PO: "cost",
  SEND_PI: "price",
  CONFIRM_PAYMENT: "price",
  PACK_ORDER: "price",
  RECOUNT_CARTONS: "price",
  ADD_SHIPPING_DOCUMENTS: "price",
};

/**
 * The kinds of task that are about an SPR, and so open it and say what it
 * buys. They are the kinds whose amount is a cost, so the two lists can never
 * disagree.
 */
export const SPR_TASK_KINDS: ReadonlySet<TaskKind> = new Set(
  TASK_KINDS.filter((kind) => TASK_AMOUNT_BASIS[kind] === "cost"),
);
