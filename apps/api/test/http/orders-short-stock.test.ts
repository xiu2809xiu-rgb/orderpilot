import {
  salesOrderListSchema,
  salesOrderResponseSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API } from "../support/auth.js";
import {
  enteredOrders,
  type EnteredOrders,
} from "../support/entered-orders.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const O = `${API}/orders`;
/** More than any item holds, so stock never covers an order for it. */
const TOO_MANY = "99999";

// The orders service's own tests hold the rule for every status, with area 2's
// workflow standing in. Here the real workflow moves the order.
describe("an order that asks for more than is in stock (#738)", () => {
  let t: TestApp;
  let orders: EnteredOrders;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    orders = await enteredOrders(t);
  });
  afterAll(async () => {
    await t.close();
  });

  /** Whether each place that can say so says that the order is short. */
  const saysShort = async (orderNo: string) => {
    const rows = async (query: string) =>
      salesOrderListSchema.parse(await orders.get("SUPPORT", `${O}?${query}`));
    const [row] = (await rows(`search=${orderNo}`)).data;
    const waiting = await rows("stock=waiting&source=stored&pageSize=200");
    const page = salesOrderResponseSchema.parse(
      await orders.get("SUPPORT", `${O}/${orderNo}`),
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
    const orderNo = await orders.submit("PO-SHORT-PACKED", TOO_MANY);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    await orders.checkStock(orderNo, true);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    const packing = await orders.doTask("WAREHOUSE", "PACK_ORDER", orderNo);
    expect(await saysShort(orderNo)).toEqual(NOWHERE);

    await orders.undoTask("WAREHOUSE", packing);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);
  });

  it("is short while it is held for stock, and not once Support has cancelled it", async () => {
    const orderNo = await orders.submit("PO-SHORT-CANCELLED", TOO_MANY);
    await orders.checkStock(orderNo, false);
    expect(await saysShort(orderNo)).toEqual(EVERYWHERE);

    await orders.cancel(orderNo);
    expect(await saysShort(orderNo)).toEqual(NOWHERE);
  });
});
