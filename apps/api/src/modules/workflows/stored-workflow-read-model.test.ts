import { describe, expect, it } from "vitest";
import type { CustomerLookup } from "../master-data/customer-lookup.js";
import type { OrderDirectory } from "../orders/domain/order-directory.js";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import { facts } from "../orders/domain/test-facts.js";
import type { OrderWorkflowRepository } from "./order-workflow.repository.js";
import type {
  StockSprRepository,
  StoredStockSpr,
} from "./stock-spr.repository.js";
import { StoredWorkflowReadModel } from "./stored-workflow-read-model.js";
import type { RoleTask } from "./workflow-task.repository.js";

const STARTED = new Date("2026-12-13T02:30:00.000Z");
const ORDER = "SO-20261213-0007";
const SPR = "SPR-20270104-0007";
const STORED_SPR = {
  recordNo: SPR,
  spr: {
    item: { no: "I-0008", description: "Synthetic power bank" },
    quantity: "7",
    amount: "91.91",
    currencyCode: "USD",
    basis: { monthsOfCover: "0.5" },
  },
} as unknown as StoredStockSpr;

function model(
  options: {
    readonly orders?: readonly OrderFacts[];
    readonly running?: readonly string[];
    readonly names?: ReadonlyMap<string, string>;
  } = {},
) {
  const orders = options.orders ?? [
    facts({ orderNo: ORDER, captureState: "submitted", total: "1200.00" }),
  ];
  const running = new Set(options.running ?? [ORDER]);
  const asked: string[][] = [];
  const directory: OrderDirectory = {
    list: () => Promise.resolve(orders),
    find: (no) => Promise.resolve(orders.find((o) => o.orderNo === no) ?? null),
  };
  const customers = {
    namesOf: (nos: readonly string[]) => {
      asked.push([...nos]);
      return Promise.resolve(
        options.names ?? new Map([["C-0001", "Synthetic Customer"]]),
      );
    },
  } as unknown as CustomerLookup;
  const workflows = {
    runningSince: (no: string) =>
      Promise.resolve(running.has(no) ? STARTED : null),
  } as unknown as OrderWorkflowRepository;
  const sprs = {
    find: (no: string) => Promise.resolve(no === SPR ? STORED_SPR : null),
  } as unknown as StockSprRepository;
  return {
    asked,
    read: new StoredWorkflowReadModel(directory, customers, workflows, sprs),
  };
}

function task(patch: Partial<RoleTask> = {}): RoleTask {
  return {
    id: "0190a7c2-0000-7000-8000-000000000001",
    flow: "order",
    orderRef: ORDER,
    kind: "CHECK_STOCK",
    title: "Check the stock",
    assigneeRole: "PRODUCT_MANAGER",
    createdAt: STARTED,
    dueAt: new Date("2026-12-14T02:30:00.000Z"),
    open: true,
    ...patch,
  };
}

describe("StoredWorkflowReadModel.flowOf", () => {
  it("builds the flow of a stored order the machine runs, named from master data", async () => {
    const { read } = model();
    const flow = await read.flowOf(ORDER);
    expect(flow?.order.no).toBe(ORDER);
    expect(flow?.order.customerName).toBe("Synthetic Customer");
    expect(flow?.steps[0]?.completedAt).toBe(STARTED.toISOString());
  });

  it("has no flow for a stored order the machine does not run", async () => {
    // A draft, a void order, or one submitted before the binding.
    const { read } = model({ running: [] });
    expect(await read.flowOf(ORDER)).toBeNull();
  });

  it("has no flow for an order the directory does not know", async () => {
    const { read } = model();
    expect(await read.flowOf("SO-20261213-9999")).toBeNull();
  });

  it("leaves a sample to the samples' model", async () => {
    const { read } = model({
      orders: [facts({ orderNo: "SO-0001", source: "sample" })],
      running: ["SO-0001"],
    });
    expect(await read.flowOf("SO-0001")).toBeNull();
  });

  it("shows the customer's number when master data has no name, and asks nothing when the order has one", async () => {
    const unnamed = model({ names: new Map() });
    expect((await unnamed.read.flowOf(ORDER))?.order.customerName).toBe(
      "C-0001",
    );
    const named = model({
      orders: [
        facts({
          orderNo: ORDER,
          captureState: "submitted",
          customerName: "On the order",
        }),
      ],
    });
    expect((await named.read.flowOf(ORDER))?.order.customerName).toBe(
      "On the order",
    );
    expect(named.asked).toEqual([]);
  });
});

describe("StoredWorkflowReadModel.describe", () => {
  it("gives a stored order's task the customer, the total and a due time", async () => {
    const { read } = model();
    const row = await read.describe(task(), new Date("2026-12-13T12:00:00Z"));
    expect(row).toEqual({
      id: "0190a7c2-0000-7000-8000-000000000001",
      kind: "CHECK_STOCK",
      title: "Check the stock",
      assigneeRole: "PRODUCT_MANAGER",
      orderNo: ORDER,
      ref: null,
      status: "OPEN",
      createdAt: STARTED.toISOString(),
      dueAt: "2026-12-14T02:30:00.000Z",
      overdue: false,
      customerNo: "C-0001",
      customerName: "Synthetic Customer",
      amount: "1200.00",
      currencyCode: "USD",
      priority: "normal",
    });
  });

  it("says a task past its due time is overdue", async () => {
    const { read } = model();
    const row = await read.describe(task(), new Date("2026-12-15T00:00:00Z"));
    expect(row?.overdue).toBe(true);
  });

  it("answers null for an order the directory does not know", async () => {
    const { read } = model();
    expect(
      await read.describe(task({ orderRef: "SO-20261213-9999" }), STARTED),
    ).toBeNull();
  });

  it("gives a task of an SPR's own flow the SPR and what it would buy, and no order or customer", async () => {
    const { read, asked } = model();
    const row = await read.describe(
      task({
        flow: "spr",
        orderRef: SPR,
        kind: "ROUTE_SPR",
        title: "Send the SPR to the approvers",
        assigneeRole: "SUPPORT",
      }),
      new Date("2026-12-15T00:00:00Z"),
    );
    expect(row).toEqual({
      id: "0190a7c2-0000-7000-8000-000000000001",
      kind: "ROUTE_SPR",
      title: "Send the SPR to the approvers",
      assigneeRole: "SUPPORT",
      orderNo: null,
      ref: { recordNo: SPR, navisionNo: null },
      status: "OPEN",
      createdAt: STARTED.toISOString(),
      dueAt: "2026-12-14T02:30:00.000Z",
      overdue: true,
      amount: "91.91",
      currencyCode: "USD",
      priority: "normal",
      spr: {
        itemNo: "I-0008",
        itemDescription: "Synthetic power bank",
        quantity: "7",
        monthsOfCover: "0.5",
      },
    });
    expect(asked).toEqual([]);
  });

  it("answers null for an SPR that is not stored", async () => {
    const { read } = model();
    const gone = task({ flow: "spr", orderRef: "SPR-20270104-9999" });
    expect(await read.describe(gone, STARTED)).toBeNull();
  });
});
