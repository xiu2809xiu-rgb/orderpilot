import {
  customerListSchema,
  customerResponseSchema,
  itemResponseSchema,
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
const M = `${API}/master-data`;

// Master data's own tests hold the rule for every status, with area 2's
// workflow standing in. Here the real workflow moves the order.
describe("an order entered here, on the pages of its customer and its item (#773)", () => {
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

  /** How many of the customer's orders the Customers list counts as still to ship. */
  const counted = async (): Promise<number> => {
    const { data } = customerListSchema.parse(
      await orders.get("SUPPORT", `${M}/customers?pageSize=200`),
    );
    const row = data.find(({ no }) => no === orders.customerNo);
    if (!row) throw new Error("the customer is not listed");
    return row.openOrders;
  };

  /** What each page says of the order: the state it names, or null where it is not listed. */
  const pagesOf = async (orderNo: string) => {
    const customer = customerResponseSchema.parse(
      await orders.get("SUPPORT", `${M}/customers/${orders.customerNo}`),
    ).data;
    const item = itemResponseSchema.parse(
      await orders.get("SUPPORT", `${M}/items/${orders.itemNo}`),
    ).data;
    const own = salesOrderResponseSchema.parse(
      await orders.get("SUPPORT", `${O}/${orderNo}`),
    ).data;
    const mine = (one: { readonly orderNo: string }) => one.orderNo === orderNo;
    return {
      customer: customer.orders.find(mine)?.status ?? null,
      item: item.orderLines.find(mine)?.status ?? null,
      toShip: own.lines.map(({ qtyToShip }) => Number(qtyToShip)),
    };
  };
  const stateInTheList = async (orderNo: string): Promise<string | null> => {
    const { data } = salesOrderListSchema.parse(
      await orders.get("SUPPORT", `${O}?search=${orderNo}`),
    );
    return data.find((row) => row.orderNo === orderNo)?.workflowStatus ?? null;
  };

  it("is still to ship until it leaves, packed or not, in the words of the Orders list", async () => {
    const before = await counted();
    const orderNo = await orders.submit("PO-TO-SHIP", "2");
    const isOpen = async (state: string) => {
      expect(await stateInTheList(orderNo)).toBe(state);
      expect(await pagesOf(orderNo)).toEqual({
        customer: state,
        item: state,
        toShip: [2],
      });
      expect(await counted()).toBe(before + 1);
    };
    await isOpen("Fields confirmed");

    await orders.checkStock(orderNo, true);
    await isOpen("Stock checked");

    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    await isOpen("Waiting for payment");

    await orders.doTask("WAREHOUSE", "PACK_ORDER", orderNo);
    await isOpen("Packing");
  });

  it("is on neither page once Support has cancelled it, and has nothing left to ship", async () => {
    const before = await counted();
    const orderNo = await orders.submit("PO-NOT-TO-SHIP", "2");
    await orders.checkStock(orderNo, false);
    const state = await stateInTheList(orderNo);
    const held = await pagesOf(orderNo);
    expect(state).toBe("On hold");
    expect(held.toShip).toEqual([2]);
    expect(await counted()).toBe(before + 1);

    await orders.cancel(orderNo);
    expect(await stateInTheList(orderNo)).toBe("Cancelled");
    expect(await counted()).toBe(before);
    expect(await pagesOf(orderNo)).toEqual({
      customer: null,
      item: null,
      toShip: [0],
    });
    expect(held).toMatchObject({ customer: state, item: state });
  });
});
