import { randomInt } from "node:crypto";
import {
  salesOrderResponseSchema,
  workflowTaskSchema,
  type CreateSalesOrderBody,
  type PatchSalesOrderBody,
  type Role,
  type SalesOrderDetail,
  type StockCheckInput,
  type SubmitSalesOrderBody,
} from "@orderpilot/shared";
import { callAs } from "./api.js";
import type { Method } from "./refusals.js";

/** Calls the API as `role` and gives the body of the answer it is meant to give. */
async function ask(
  role: Role,
  method: Method,
  route: string,
  body?: unknown,
  expected = 200,
): Promise<unknown> {
  const answer = await callAs(role, method, route, body);
  if (answer.status !== expected) {
    throw new Error(`${method} ${route} answered ${String(answer.status)}`);
  }
  return answer.body;
}

/** Writes an order as `role` and gives what the server now holds. */
async function write(
  ...call: Parameters<typeof ask>
): Promise<SalesOrderDetail> {
  return salesOrderResponseSchema.parse(await ask(...call)).data;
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
  return write(role, "PATCH", `/orders/${draft.orderNo}`, patch);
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
  await write("SUPPORT", "POST", `/orders/${draft.orderNo}/submit`, submit);
  return draft.orderNo;
}

/** The Product manager says whether the stock covers a new order. Gives its number. */
async function submitAndCheckStock(stockCoversOrder: boolean): Promise<string> {
  const orderNo = await submitNewOrder();
  const answer = { stockCoversOrder } satisfies StockCheckInput;
  await ask(
    "PRODUCT_MANAGER",
    "POST",
    `/workflows/orders/${orderNo}/stock-check`,
    answer,
  );
  return orderNo;
}

/** A new order that is held because the stock is short, so Support may cancel it. */
export const holdNewOrderForStock = (): Promise<string> =>
  submitAndCheckStock(false);

/** A new order whose proforma invoice Support has sent, so it may be reissued. */
export async function sendPiOfNewOrder(): Promise<string> {
  const orderNo = await submitAndCheckStock(true);
  const list = await ask(
    "SUPPORT",
    "GET",
    "/workflows/tasks?kind=SEND_PI&source=stored&pageSize=200",
  );
  const task = workflowTaskSchema
    .array()
    .parse((list as { data: unknown }).data)
    .find((one) => one.orderNo === orderNo);
  if (!task) throw new Error(`Support has no PI to send for ${orderNo}`);
  await ask("SUPPORT", "POST", `/workflows/tasks/${task.id}/complete`);
  return orderNo;
}
