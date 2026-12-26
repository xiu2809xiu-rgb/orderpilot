import { randomInt } from "node:crypto";
import {
  salesOrderResponseSchema,
  type CreateSalesOrderBody,
  type SubmitSalesOrderBody,
} from "@orderpilot/shared";
import { callAs } from "./api.js";

/**
 * Support enters and submits an order through the API, as the page does, so
 * the Product manager has its stock to check. The PO number is new on every
 * run, so a stack that is kept never refuses it. Gives the order's number.
 */
export async function submitNewOrder(): Promise<string> {
  const create = {
    customerNo: "C-0001",
    externalDocumentNo: `E2E-${String(Date.now())}-${String(randomInt(1000, 9999))}`,
    orderDate: new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Singapore",
    }),
    shipmentDate: null,
    prepaymentPercent: "100",
    lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "857.00" }],
  } satisfies CreateSalesOrderBody;
  const made = await callAs("SUPPORT", "POST", "/orders", create);
  if (made.status !== 201) {
    throw new Error(`The draft was not created: ${String(made.status)}`);
  }
  const draft = salesOrderResponseSchema.parse(made.body).data;
  const sent = await callAs(
    "SUPPORT",
    "POST",
    `/orders/${draft.orderNo}/submit`,
    { version: draft.version ?? 1 } satisfies SubmitSalesOrderBody,
  );
  if (sent.status !== 200) {
    throw new Error(`The draft was not submitted: ${String(sent.status)}`);
  }
  return draft.orderNo;
}
