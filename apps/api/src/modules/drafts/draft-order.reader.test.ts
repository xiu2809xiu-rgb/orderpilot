import type { SalesOrderDetail } from "@orderpilot/shared";
import {
  createSyntheticDataset,
  type SampleOrder,
  type SampleScreenState,
} from "@orderpilot/synthetic-data";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../../common/domain-error.js";
import type { ReportedOrderStatus } from "../checks/domain/order-status-reader.js";
import type { OrdersService } from "../orders/orders.service.js";
import type { WorkflowOrderStatusReader } from "../workflows/workflow-order-status-reader.js";
import { DraftOrderReader } from "./draft-order.reader.js";

const dataset = createSyntheticDataset();

/** The first sample in a state, as the orders service hands it on. */
function sampleAt(state: SampleScreenState): SampleOrder {
  const found = dataset.orders.find((one) => one.sampleScreenState === state);
  if (!found) throw new Error(`no sample is at ${state}`);
  return found;
}

function detail(over: Partial<SalesOrderDetail>): SalesOrderDetail {
  return {
    orderNo: "SO-20261230-0001",
    source: "stored",
    customerNo: "C-0001",
    customerName: "Synthetic Trading Pte Ltd",
    externalDocumentNo: "PO-IN-4100",
    orderDate: "2026-12-20",
    shipmentDate: "2027-01-08",
    lines: [],
    ...over,
  } as unknown as SalesOrderDetail;
}

function readerOf(
  order: SalesOrderDetail,
  report: Pick<ReportedOrderStatus, "status" | "ownerRole"> | null = null,
) {
  const statusOf = vi.fn(() => Promise.resolve(report));
  const reader = new DraftOrderReader(
    { one: () => Promise.resolve(order) } as unknown as OrdersService,
    { statusOf } as unknown as WorkflowOrderStatusReader,
    () => dataset,
  );
  const read = () => reader.read(order.orderNo, "SUPPORT");
  return { statusOf, read, told: async () => (await read()).told };
}

describe("what the reader tells a draft about an order", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-31T04:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("takes the state of a sample that no workflow runs, and the day its goods left, from the sample itself", async () => {
    const { header, milestones } = sampleAt("sample-awb-overdue");
    const { told } = readerOf(detail({ orderNo: header.no, source: "sample" }));
    expect(milestones.shipped).toBeDefined();
    expect(await told()).toEqual({
      status:
        "Your order has shipped, and we are waiting for its shipping documents.",
      shipping: `The goods shipped on ${new Date(
        `${milestones.shipped ?? ""}T00:00:00Z`,
      ).toLocaleDateString("en-SG", {
        dateStyle: "medium",
        timeZone: "UTC",
      })}.`,
    });
  });

  it("follows the workflow for a sample that it runs, once a person has moved it on", async () => {
    const { header } = sampleAt("sample-awaiting-payment");
    const { told } = readerOf(
      detail({ orderNo: header.no, source: "sample" }),
      { status: { code: "Paid", label: "Paid" }, ownerRole: "WAREHOUSE" },
    );
    expect(await told()).toEqual({
      status:
        "We have received your payment, and your order is with our warehouse.",
      shipping: "The expected ship date is 8 Jan 2027.",
    });
  });

  it("takes the state of an order entered here from the workflow", async () => {
    const { told, statusOf } = readerOf(detail({}), {
      status: { code: "Packing", label: "Packing" },
      ownerRole: "SUPPORT",
    });
    expect(await told()).toEqual({
      status: "Your order is packed.",
      shipping: "The expected ship date is 8 Jan 2027.",
    });
    expect(statusOf).toHaveBeenCalledWith("SO-20261230-0001");
  });

  it("asks who the order waits on", async () => {
    const at = (ownerRole: "SUPPORT" | "PRODUCT_MANAGER") =>
      readerOf(detail({}), {
        status: { code: "StockChecked", label: "Stock checked" },
        ownerRole,
      }).told();
    expect((await at("SUPPORT")).status).toBe(
      "We are preparing the proforma invoice for your order.",
    );
    expect((await at("PRODUCT_MANAGER")).status).toBeNull();
  });

  it("names no day for the goods of an order entered here, because its date is the expected one", async () => {
    const { told } = readerOf(detail({ shipmentDate: "2026-12-20" }), {
      status: { code: "Released", label: "Released to the forwarder" },
      ownerRole: "SUPPORT",
    });
    expect(await told()).toEqual({
      status: "Your order has shipped.",
      shipping: null,
    });
  });

  it("counts the days in Singapore", async () => {
    // 1 January there, and still 31 December in UTC.
    vi.setSystemTime(new Date("2026-12-31T16:30:00Z"));
    const { told } = readerOf(detail({ shipmentDate: "2026-12-31" }), {
      status: { code: "Packing", label: "Packing" },
      ownerRole: "SUPPORT",
    });
    expect((await told()).shipping).toBe("The ship date is not confirmed yet.");
  });

  it.each([
    ["no workflow runs", null],
    [
      "has a state this app does not know",
      {
        status: { code: "SomethingNew", label: "Something new" },
        ownerRole: "SUPPORT",
      },
    ],
  ] as const)(
    "gives an order that %s no state, and no ship date",
    async (_what, report) => {
      const { told } = readerOf(detail({}), report);
      expect(await told()).toEqual({
        status: null,
        shipping: "The ship date is not confirmed yet.",
      });
    },
  );

  it("gives what we have of an item, once for all its lines", async () => {
    const line = (
      itemNo: string,
      quantity: string,
      shortBy: string | null,
    ) => ({
      itemNo,
      description: `Item ${itemNo}`,
      quantity,
      shortBy,
      unitPrice: { masked: false, value: "125.00" },
    });
    const { read } = readerOf(
      detail({
        lines: [
          line("I-0001", "30.00", "10.00"),
          line("I-0002", "4.00", null),
          line("I-0001", "80.00", "10.00"),
        ] as unknown as SalesOrderDetail["lines"],
      }),
    );
    const { lines, short } = await read();
    expect(lines).toEqual([
      { itemNo: "I-0001", description: "Item I-0001", quantity: "30.00" },
      { itemNo: "I-0002", description: "Item I-0002", quantity: "4.00" },
      { itemNo: "I-0001", description: "Item I-0001", quantity: "80.00" },
    ]);
    expect(short).toEqual([
      {
        itemNo: "I-0001",
        description: "Item I-0001",
        ordered: "110.00",
        available: "100.00",
      },
    ]);
  });

  it("gives a sample that is not in the set no state either", async () => {
    const { told } = readerOf(detail({ orderNo: "SO-9999", source: "sample" }));
    expect((await told()).status).toBeNull();
  });
});

describe("the order of a draft that is there already", () => {
  const openWith = (one: () => Promise<SalesOrderDetail>) => {
    const statusOf = vi.fn(() => Promise.resolve(null));
    const reader = new DraftOrderReader(
      { one } as unknown as OrdersService,
      { statusOf } as unknown as WorkflowOrderStatusReader,
      () => dataset,
    );
    return { order: reader.open("SO-20261230-0001", "SUPPORT"), statusOf };
  };

  it("is what the draft may know of it, and no workflow is asked where it stands", async () => {
    const { order, statusOf } = openWith(() => Promise.resolve(detail({})));
    expect(await order).toEqual({
      orderNo: "SO-20261230-0001",
      customerNo: "C-0001",
      customerName: "Synthetic Trading Pte Ltd",
      customerPoReference: "PO-IN-4100",
      orderDate: "2026-12-20",
      lines: [],
      short: [],
    });
    expect(statusOf).not.toHaveBeenCalled();
  });

  it("is null when the person cannot open it, and any other fault is a fault", async () => {
    const gone = openWith(() => Promise.reject(new NotFoundError("Order")));
    expect(await gone.order).toBeNull();
    const broken = openWith(() => Promise.reject(new Error("no database")));
    await expect(broken.order).rejects.toThrow("no database");
  });
});
