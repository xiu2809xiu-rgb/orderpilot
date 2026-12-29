import { randomInt } from "node:crypto";
import {
  salesOrderResponseSchema,
  type CreateSalesOrderBody,
  type PatchSalesOrderBody,
  type Role,
  type SalesOrderDetail,
  type SubmitSalesOrderBody,
} from "@orderpilot/shared";
import { callAs } from "./api.js";
import type { Method } from "./refusals.js";

/** Writes an order as `role` and gives what the server now holds. */
async function write(
  role: Role,
  method: Method,
  route: string,
  body: unknown,
  expected: number,
): Promise<SalesOrderDetail> {
  const answer = await callAs(role, method, route, body);
  if (answer.status !== expected) {
    throw new Error(`${method} ${route} answered ${String(answer.status)}`);
  }
  return salesOrderResponseSchema.parse(answer.body).data;
}

/** The one line of the orders these helpers make. */
const lineOf = (quantity: string) => [
  { itemNo: "I-0001", quantity, unitPrice: "857.00" },
];

/**
 * Support enters an order through the API, as the page does, and leaves it a
 * draft. The PO number is new on every run, so a stack that is kept never
 * refuses it.
 */
export function storeNewDraft(): Promise<SalesOrderDetail> {
  const create = {
    customerNo: "C-0001",
    externalDocumentNo: `E2E-${String(Date.now())}-${String(randomInt(1000, 9999))}`,
    orderDate: new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Singapore",
    }),
    shipmentDate: null,
    prepaymentPercent: "100",
    lines: lineOf("2"),
  } satisfies CreateSalesOrderBody;
  return write("SUPPORT", "POST", "/orders", create, 201);
}

/** The quantity of a draft's line, changed through the API by `role`. */
export function changeDraft(
  role: Role,
  draft: SalesOrderDetail,
  quantity: string,
): Promise<SalesOrderDetail> {
  const patch = {
    version: draft.version ?? 1,
    lines: lineOf(quantity),
  } satisfies PatchSalesOrderBody;
  return write(role, "PATCH", `/orders/${draft.orderNo}`, patch, 200);
}

/**
 * Support enters and submits an order through the API, so the Product manager
 * has its stock to check. Gives the order's number.
 */
export async function submitNewOrder(): Promise<string> {
  const draft = await storeNewDraft();
  const submit = {
    version: draft.version ?? 1,
  } satisfies SubmitSalesOrderBody;
  await write(
    "SUPPORT",
    "POST",
    `/orders/${draft.orderNo}/submit`,
    submit,
    200,
  );
  return draft.orderNo;
}
