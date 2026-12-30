import {
  ROLES,
  salesOrderListSchema,
  salesOrderResponseSchema,
  workflowTaskSchema,
  type Role,
  type TaskKind,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const O = `${API}/orders`;
const W = `${API}/workflows`;
/** More than any item holds, so stock never covers an order for it. */
const TOO_MANY = "99999";

// The orders service's own tests hold the rule for every status, with area 2's
// workflow standing in. Here the real workflow moves the order.
describe("an order that asks for more than is in stock (#738)", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const { customers, items } = syntheticDataset();
  const [customer] = customers;
  const [item] = items;
  if (!customer || !item) throw new Error("the set is empty");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
  });
  afterAll(async () => {
    await t.close();
  });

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
  const send = async (role: Role, path: string, body: object, status = 200) => {
    const res = await call(t, as(role), "post", path, { csrf: true, body });
    expect(res.status, res.text).toBe(status);
    return res.body as unknown;
  };

  /** Support enters and submits an order, with nothing to pay before it ships. */
  const submit = async (externalDocumentNo: string): Promise<string> => {
    const { orderNo, version } = salesOrderResponseSchema.parse(
      await send(
        "SUPPORT",
        O,
        {
          customerNo: customer.no,
          externalDocumentNo,
          orderDate: "2026-11-10",
          shipmentDate: null,
          prepaymentPercent: "0",
          lines: [{ itemNo: item.no, quantity: TOO_MANY, unitPrice: "12.50" }],
        },
        201,
      ),
    ).data;
    await send("SUPPORT", `${O}/${orderNo}/submit`, { version });
    return orderNo;
  };
  const checkStock = (orderNo: string, stockCoversOrder: boolean) =>
    send("PRODUCT_MANAGER", `${W}/orders/${orderNo}/stock-check`, {
      stockCoversOrder,
    });
  /** The person whose turn it is does what their task asks. Gives its id. */
  const doTask = async (
    role: Role,
    kind: TaskKind,
    orderNo: string,
  ): Promise<string> => {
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
  };

  /** Whether each place that can say so says that the order is short. */
  const saysShort = async (orderNo: string) => {
    const rows = async (query: string) =>
      salesOrderListSchema.parse(await get("SUPPORT", `${O}?${query}`));
    const [row] = (await rows(`search=${orderNo}`)).data;
    const waiting = await rows("stock=waiting&source=stored&pageSize=200");
    const page = salesOrderResponseSchema.parse(
      await get("SUPPORT", `${O}/${orderNo}`),
    ).data;
    expect(row?.orderNo).toBe(orderNo);
    expect(waiting.meta.total).toBe(waiting.data.length);
    return {
      row: row?.shortage !== null && row?.shortageCount === 1,
      filter: waiting.data.some((one) => one.orderNo === orderNo),
      page: page.shortage !== null && page.shortageCount === 1,
      line: page.lines.some(({ shortBy }) => shortBy !== null),
    };
  };
  const EVERYWHERE = { row: true, filter: true, page: true, line: true };
  const NOWHERE = { row: false, filter: false, page: false, line: false };

  it("is short until the warehouse has packed it, and again when that is taken back", async () => {
    const orderNo = await submit("PO-SHORT-PACKED");
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    await checkStock(orderNo, true);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    await doTask("SUPPORT", "SEND_PI", orderNo);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    const packing = await doTask("WAREHOUSE", "PACK_ORDER", orderNo);
    expect(await saysShort(orderNo)).toEqual(NOWHERE);

    await send("WAREHOUSE", `${W}/tasks/${packing}/undo`, {});
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);
  });

  it("is short while it is held for stock, and not once Support has cancelled it", async () => {
    const orderNo = await submit("PO-SHORT-CANCELLED");
    await checkStock(orderNo, false);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    await send("SUPPORT", `${W}/orders/${orderNo}/cancel`, {
      reason: "The customer will not order fewer.",
    });
    expect(await saysShort(orderNo)).toEqual(NOWHERE);
  });
});
