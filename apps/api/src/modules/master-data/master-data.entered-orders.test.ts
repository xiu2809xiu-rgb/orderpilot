import {
  ORDER_STATUSES,
  type CustomerDetail,
  type ItemDetail,
} from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../connectors/testing/fake-runtime.contract.js";
import { SampleOrderSource } from "../orders/directory/sample-order-source.js";
import type { OrderDirectory } from "../orders/domain/order-directory.js";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import { facts } from "../orders/domain/test-facts.js";
import { toldSprDirectory } from "../sprs/testing/told-spr-directory.contract.js";
import {
  toldStatusReader,
  type At,
} from "../workflows/testing/told-status-reader.contract.js";
import { MasterDataService } from "./master-data.service.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";

const dataset = createSyntheticDataset();
const samples = new SampleOrderSource(() => dataset);
const [customer] = dataset.customers;
const [item] = dataset.items;
if (!customer || !item) throw new Error("the set is empty");

const ORDER = "SO-20261108-0001";
const order = (patch: Partial<OrderFacts> = {}): OrderFacts =>
  facts({
    orderNo: ORDER,
    captureState: "submitted",
    customerNo: customer.no,
    lines: [
      {
        lineNo: 1,
        itemNo: item.no,
        description: item.description,
        quantity: "3.000",
        unitPrice: "12.50",
        qtyToShip: "3.000",
      },
    ],
    ...patch,
  });

/** Master data over the samples and these orders, with the workflow where a test puts it. */
function over(
  orders: readonly OrderFacts[],
  held: Readonly<Record<string, At>> = {},
  fails: Error | null = null,
) {
  const directory: OrderDirectory = {
    list: async () => [...(await samples.list()), ...orders],
    find: (no) =>
      Promise.resolve(orders.find(({ orderNo }) => orderNo === no) ?? null),
  };
  const { reader, asked } = toldStatusReader(held, fails);
  const masterData = new MockBusinessCentralMasterData(() => dataset);
  const clock = new FakeClock(Date.parse(`${dataset.asOf}T04:00:00.000Z`));
  return {
    service: new MasterDataService(
      masterData,
      directory,
      clock,
      reader,
      toldSprDirectory(() => dataset).directory,
      new StockCoverLookup(masterData, clock),
    ),
    asked,
  };
}

const openOrdersOf = async (service: MasterDataService): Promise<number> => {
  const { items } = await service.listCustomers({ page: 1, pageSize: 200 });
  return items.find(({ no }) => no === customer.no)?.openOrders ?? -1;
};
const onTheCustomer = (
  { orders }: CustomerDetail,
  no = ORDER,
): string | undefined => orders.find(({ orderNo }) => orderNo === no)?.status;
const onTheItem = ({ orderLines }: ItemDetail, no = ORDER) =>
  orderLines.find(({ orderNo }) => orderNo === no);

// "To ship" on these pages is what is still open: an order entered here follows
// its workflow, whose reader is area 2's own. The HTTP test runs the real one.
describe("an order entered here, by where the workflow has it (#773)", () => {
  /** What the list, the customer's page and the item's page say, against the samples alone. */
  const seenAt = async (at?: At) => {
    const { service } = over([order()], at ? { [ORDER]: at } : {});
    const without = over([]).service;
    const line = onTheItem(await service.item(item.no, "SUPPORT"));
    return {
      counted: (await openOrdersOf(service)) - (await openOrdersOf(without)),
      customer: onTheCustomer(await service.customer(customer.no, "SUPPORT")),
      item: line?.status,
      quantity: line?.quantity,
    };
  };
  const openAs = (state: string) => ({
    counted: 1,
    customer: state,
    item: state,
    quantity: "3.000",
  });
  const NOT_OPEN = {
    counted: 0,
    customer: undefined,
    item: undefined,
    quantity: undefined,
  };

  /** The state the Orders list names for each, while the goods have not left. */
  const TO_SHIP: Partial<Record<(typeof ORDER_STATUSES)[number], string>> = {
    Received: "PO received",
    Confirmed: "Fields confirmed",
    StockChecked: "Stock checked",
    AwaitingSpr: "Waiting for SPR approval",
    SprApproved: "SPR approved",
    AwaitingPayment: "Waiting for payment",
    Paid: "Paid",
    Packing: "Packing",
    Invoiced: "Invoiced",
  };

  it.each(ORDER_STATUSES.filter((status) => status !== "OnHold"))(
    "at %s",
    async (status) => {
      const state = TO_SHIP[status];
      expect(await seenAt({ status })).toEqual(
        state === undefined ? NOT_OPEN : openAs(state),
      );
    },
  );

  it("on hold, is as open as it was where it was held", async () => {
    expect(
      await seenAt({ status: "OnHold", resumeTo: "StockChecked" }),
    ).toEqual(openAs("On hold"));
    expect(await seenAt({ status: "OnHold", resumeTo: "Released" })).toEqual(
      NOT_OPEN,
    );
  });

  it("stays open as submitted while no workflow runs it", async () => {
    expect(await seenAt()).toEqual(openAs("Submitted"));
  });

  it("leaves an item's stock figures as they are, wherever the order is", async () => {
    const figures = async (service: MasterDataService) => {
      const { qtyOnSalesOrder, availableStock, availability } =
        await service.item(item.no, "SUPPORT");
      return { qtyOnSalesOrder, availableStock, availability };
    };
    const before = await figures(over([]).service);
    for (const status of ["Received", "Packing", "Cancelled"] as const) {
      const { service } = over([order()], { [ORDER]: { status } });
      expect(await figures(service)).toEqual(before);
    }
  });

  it("is in what open orders need of the item, beside Business Central's figure, until it has left", async () => {
    const needs = async (service: MasterDataService) => {
      const { qtyOnSalesOrder, salesOrderBreakdown } = await service.item(
        item.no,
        "SUPPORT",
      );
      const { listed, heldOut } = salesOrderBreakdown;
      return { figure: qtyOnSalesOrder, listed: Number(listed), heldOut };
    };
    const before = await needs(over([]).service);
    for (const [status, more] of [
      ["Received", 3],
      ["Cancelled", 0],
    ] as const) {
      const { service } = over([order()], { [ORDER]: { status } });
      expect(await needs(service), status).toEqual({
        ...before,
        listed: before.listed + more,
      });
    }
  });

  it("asks the workflow once for a page that counts or lists orders, about the submitted ones alone, and never when there is none", async () => {
    const { service, asked } = over([
      order(),
      order({ orderNo: "SO-20261108-0002" }),
      order({ orderNo: "SO-20261108-0003", captureState: "draft" }),
      order({ orderNo: "SO-20261108-0004", captureState: "void" }),
    ]);
    const both = [[ORDER, "SO-20261108-0002"]];
    for (const read of [
      () => service.listCustomers({ page: 1, pageSize: 25 }),
      () => service.customer(customer.no, "SUPPORT"),
      () => service.item(item.no, "SUPPORT"),
    ]) {
      asked.length = 0;
      await read();
      expect(asked).toEqual(both);
    }
    const quiet = over([order({ captureState: "draft" })]);
    await quiet.service.listCustomers({ page: 1, pageSize: 25 });
    await quiet.service.item(item.no, "SUPPORT");
    expect(quiet.asked).toEqual([]);
  });

  it("answers those pages with an error when the workflow cannot be read, and never with a count that may be wrong", async () => {
    const { service } = over([order()], {}, new Error("the workflow is down"));
    for (const read of [
      () => service.listCustomers({ page: 1, pageSize: 25 }),
      () => service.customer(customer.no, "SUPPORT"),
      () => service.item(item.no, "SUPPORT"),
    ]) {
      await expect(read()).rejects.toThrow("the workflow is down");
    }
  });

  it("needs no workflow for the Items list and a vendor's page, which show no sales order", async () => {
    const down = over([order()], {}, new Error("the workflow is down"));
    const without = over([]);
    const query = { page: 1, pageSize: 200 };
    expect(await down.service.listItems(query, "SUPPORT")).toEqual(
      await without.service.listItems(query, "SUPPORT"),
    );
    expect(await down.service.vendor(item.vendorNo, "SUPPORT")).toEqual(
      await without.service.vendor(item.vendorNo, "SUPPORT"),
    );
    expect(down.asked).toEqual([]);
  });
});
