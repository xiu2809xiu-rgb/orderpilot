import {
  ROLES,
  salesOrderResponseSchema,
  workflowTaskSchema,
  type Role,
  type TaskKind,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { expect } from "vitest";
import { API, call, demoSignIn, type Browser } from "./auth.js";
import type { TestApp } from "./test-app.js";

const O = `${API}/orders`;
const W = `${API}/workflows`;

/** Orders entered here, and moved on by the people whose turn it is: the real workflow runs them. */
export interface EnteredOrders {
  /** Whose orders these are, and the item each asks for. */
  readonly customerNo: string;
  readonly itemNo: string;
  readonly get: (role: Role, path: string) => Promise<unknown>;
  /** Support enters and submits an order, by default with nothing to pay before it ships. Gives its number. */
  readonly submit: (
    externalDocumentNo: string,
    /** Several give the item a line for each. */
    quantity: string | readonly string[],
    terms?: { prepaymentPercent?: string; shipmentDate?: string },
  ) => Promise<string>;
  /** Support confirms the order's next PO version: the same item, in another quantity. */
  readonly revise: (
    orderNo: string,
    externalDocumentNo: string,
    quantity: string,
    poVersionNo: number,
  ) => Promise<void>;
  readonly checkStock: (
    orderNo: string,
    stockCoversOrder: boolean,
  ) => Promise<void>;
  /** The person whose turn it is does what their task asks. Gives its id. */
  readonly doTask: (
    role: Role,
    kind: TaskKind,
    orderNo: string,
  ) => Promise<string>;
  readonly undoTask: (role: Role, taskId: string) => Promise<void>;
  /** Finance confirms a prepayment in USD. */
  readonly pay: (orderNo: string, amount: string) => Promise<void>;
  /** Support cancels an order that is held for short stock. */
  readonly cancel: (orderNo: string) => Promise<void>;
}

/** Signs in once as every role, for the tests of one file. */
export async function enteredOrders(t: TestApp): Promise<EnteredOrders> {
  const { customers, items } = syntheticDataset();
  const [customer] = customers;
  const [item] = items;
  if (!customer || !item) throw new Error("the set is empty");
  const sessions = new Map<Role, Browser>();
  for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));

  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`no session for ${role}`);
    return browser;
  };
  const get = async (role: Role, path: string): Promise<unknown> => {
    const res = await call(t, as(role), "get", path);
    expect(res.status, res.text).toBe(200);
    return res.body;
  };
  const send = async (
    role: Role,
    path: string,
    body: object,
    status = 200,
  ): Promise<unknown> => {
    const res = await call(t, as(role), "post", path, { csrf: true, body });
    expect(res.status, res.text).toBe(status);
    return res.body;
  };

  const poOf = (
    externalDocumentNo: string,
    quantity: string | readonly string[],
    terms?: { prepaymentPercent?: string; shipmentDate?: string },
  ) => ({
    customerNo: customer.no,
    externalDocumentNo,
    orderDate: "2026-11-10",
    shipmentDate: terms?.shipmentDate ?? null,
    prepaymentPercent: terms?.prepaymentPercent ?? "0",
    lines: [quantity].flat().map((one) => ({
      itemNo: item.no,
      quantity: one,
      unitPrice: "12.50",
    })),
  });

  return {
    customerNo: customer.no,
    itemNo: item.no,
    get,
    async submit(externalDocumentNo, quantity, terms) {
      const { orderNo, version } = salesOrderResponseSchema.parse(
        await send(
          "SUPPORT",
          O,
          poOf(externalDocumentNo, quantity, terms),
          201,
        ),
      ).data;
      await send("SUPPORT", `${O}/${orderNo}/submit`, { version });
      return orderNo;
    },
    async revise(orderNo, externalDocumentNo, quantity, poVersionNo) {
      await send(
        "SUPPORT",
        `${O}/${orderNo}/po-versions`,
        {
          ...poOf(externalDocumentNo, quantity),
          confirmed: true,
          expectedPoVersionNo: poVersionNo,
        },
        201,
      );
    },
    async checkStock(orderNo, stockCoversOrder) {
      await send("PRODUCT_MANAGER", `${W}/orders/${orderNo}/stock-check`, {
        stockCoversOrder,
      });
    },
    async doTask(role, kind, orderNo) {
      const { data } = (await get(
        role,
        `${W}/tasks?kind=${kind}&source=stored&pageSize=200`,
      )) as { data: unknown };
      const task = workflowTaskSchema
        .array()
        .parse(data)
        .find((one) => one.orderNo === orderNo);
      if (!task) throw new Error(`${role} has no ${kind} for ${orderNo}`);
      await send(role, `${W}/tasks/${task.id}/complete`, {});
      return task.id;
    },
    async undoTask(role, taskId) {
      await send(role, `${W}/tasks/${taskId}/undo`, {});
    },
    async pay(orderNo, amount) {
      await send("FINANCE", `${W}/orders/${orderNo}/payments`, {
        paymentType: "prepayment",
        amount,
        currencyCode: "USD",
        reference: `TT-${orderNo}`,
        paidOn: "2026-11-11",
      });
    },
    async cancel(orderNo) {
      await send("SUPPORT", `${W}/orders/${orderNo}/cancel`, {
        reason: "The customer will not order fewer.",
      });
    },
  };
}
