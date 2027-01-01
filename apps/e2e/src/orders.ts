import { randomInt } from "node:crypto";
import {
  salesOrderResponseSchema,
  workflowTaskSchema,
  type ConfirmPoVersionBody,
  type CreateSalesOrderBody,
  type PatchSalesOrderBody,
  type Role,
  type SalesOrderDetail,
  type StockCheckInput,
  type SubmitSalesOrderBody,
  type TaskKind,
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
const lineOf = (quantity: string, unitPrice = "857.00") => [
  { itemNo: "I-0001", quantity, unitPrice },
];

/** A PO as Support enters it. Its number is new on every run, so a stack that is kept never refuses it. */
const newPo = () =>
  ({
    customerNo: "C-0001",
    externalDocumentNo: `E2E-${String(Date.now())}-${String(randomInt(1000, 9999))}`,
    orderDate: new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Singapore",
    }),
    shipmentDate: null,
    prepaymentPercent: "100",
    lines: lineOf("2"),
  }) satisfies CreateSalesOrderBody;

/**
 * Support enters an order through the API, as the page does, and leaves it a
 * draft.
 */
export function storeNewDraft(
  po: CreateSalesOrderBody = newPo(),
): Promise<SalesOrderDetail> {
  return write("SUPPORT", "POST", "/orders", po, 201);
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
export async function submitNewOrder(
  po?: CreateSalesOrderBody,
): Promise<string> {
  const draft = await storeNewDraft(po);
  const submit = {
    version: draft.version ?? 1,
  } satisfies SubmitSalesOrderBody;
  await write("SUPPORT", "POST", `/orders/${draft.orderNo}/submit`, submit);
  return draft.orderNo;
}

/** The customer sends the first PO of an order again, with `quantity` of its item. */
export async function revisePo(
  orderNo: string,
  externalDocumentNo: string,
  quantity: string,
): Promise<void> {
  const again = {
    ...newPo(),
    externalDocumentNo,
    lines: lineOf(quantity),
    confirmed: true,
    expectedPoVersionNo: 1,
  } satisfies ConfirmPoVersionBody;
  await ask("SUPPORT", "POST", `/orders/${orderNo}/po-versions`, again, 201);
}

/**
 * An order whose customer has sent the PO again, with one more of its item, so
 * that it has two PO versions. Gives its number.
 */
export async function reviseNewOrder(): Promise<string> {
  const po = newPo();
  const orderNo = await submitNewOrder(po);
  await revisePo(orderNo, po.externalDocumentNo, "3");
  return orderNo;
}

/** The Product manager says whether the stock covers a new order. Gives its number. */
async function submitAndCheckStock(
  stockCoversOrder: boolean,
  po?: CreateSalesOrderBody,
): Promise<string> {
  const orderNo = await submitNewOrder(po);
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

/**
 * An order for more of one item than anybody holds, on two of its lines, which
 * the Product manager has found short. Gives what the server now holds.
 */
export async function holdShortOrder(): Promise<SalesOrderDetail> {
  const orderNo = await submitAndCheckStock(false, {
    ...newPo(),
    lines: [...lineOf("60000", "1.00"), ...lineOf("39999", "1.00")],
  });
  return orderNow(orderNo);
}

/**
 * Such an order once Support has asked its customer for a revised PO: nobody
 * has a task on it until that PO comes.
 */
export async function orderThatWaitsForPo(): Promise<SalesOrderDetail> {
  const order = await holdShortOrder();
  await finishTask("SUPPORT", "REQUEST_PO_REVISION", order.orderNo);
  return order;
}

/** What the server holds of an order now. */
export const orderNow = (orderNo: string): Promise<SalesOrderDetail> =>
  write("SUPPORT", "GET", `/orders/${orderNo}`);

/** A new order that the stock covers, so Support has its proforma invoice to send. */
export const coverNewOrder = (): Promise<string> => submitAndCheckStock(true);

/** The person whose turn it is marks their task on an order as done. */
async function finishTask(
  role: Role,
  kind: TaskKind,
  orderNo: string,
): Promise<void> {
  const list = await ask(
    role,
    "GET",
    `/workflows/tasks?kind=${kind}&source=stored&pageSize=200`,
  );
  const task = workflowTaskSchema
    .array()
    .parse((list as { data: unknown }).data)
    .find((one) => one.orderNo === orderNo);
  if (!task) throw new Error(`${role} has no ${kind} for ${orderNo}`);
  await ask(role, "POST", `/workflows/tasks/${task.id}/complete`);
}

/** Support marks the proforma invoice of an order as sent. */
export const sendPi = (orderNo: string): Promise<void> =>
  finishTask("SUPPORT", "SEND_PI", orderNo);

/** A new order whose proforma invoice Support has sent, so it may be reissued. */
export async function sendPiOfNewOrder(
  po?: CreateSalesOrderBody,
): Promise<string> {
  const orderNo = await submitAndCheckStock(true, po);
  await sendPi(orderNo);
  return orderNo;
}

/**
 * A new order for more than any item holds, with nothing to pay first, so the
 * warehouse has it to pack. Gives its number.
 */
export const shortOrderToPack = (): Promise<string> =>
  sendPiOfNewOrder({
    ...newPo(),
    prepaymentPercent: "0",
    lines: lineOf("99999", "1.00"),
  });

/** The warehouse marks an order as packed. */
export const packOrder = (orderNo: string): Promise<void> =>
  finishTask("WAREHOUSE", "PACK_ORDER", orderNo);
