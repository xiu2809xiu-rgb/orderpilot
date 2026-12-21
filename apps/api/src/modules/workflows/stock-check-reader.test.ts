import { describe, expect, it } from "vitest";
import type { StockLookup } from "../master-data/stock-lookup.js";
import type { OrderDirectory } from "../orders/domain/order-directory.js";
import { facts } from "../orders/domain/test-facts.js";
import type { OrderSnapshot } from "./domain/order-state-machine.js";
import type { OrderWorkflowService } from "./order-workflow.service.js";
import { StockCheckReader, stockCheckStands } from "./stock-check-reader.js";

const ORDER = "SO-20261215-0003";

function snapshot(patch: Partial<OrderSnapshot> = {}): OrderSnapshot {
  return {
    status: "Confirmed",
    prepaymentDue: null,
    stockCoversOrder: null,
    holds: [],
    resumeTo: null,
    enteredAt: "2026-12-15T02:00:00.000Z",
    ...patch,
  };
}

const LINES = [
  {
    lineNo: 1,
    itemNo: "I-0001",
    description: "Synthetic dock",
    quantity: "40.000",
    unitPrice: "120.00",
    qtyToShip: "40.000",
  },
  {
    lineNo: 2,
    itemNo: "I-0404",
    description: "Synthetic cable",
    quantity: "5.000",
    unitPrice: "9.00",
    qtyToShip: "5.000",
  },
];

function reader(state: OrderSnapshot | null) {
  const workflow = {
    snapshotOf: () => Promise.resolve(state),
  } as unknown as OrderWorkflowService;
  const order = facts({
    orderNo: ORDER,
    captureState: "submitted",
    lines: LINES,
  });
  const directory: OrderDirectory = {
    list: () => Promise.resolve([order]),
    find: (no) => Promise.resolve(no === ORDER ? order : null),
  };
  const asked: string[][] = [];
  const stock = {
    availableStockOf: (itemNos: readonly string[]) => {
      asked.push([...itemNos]);
      // I-0404 is not in master data.
      return Promise.resolve(new Map([["I-0001", "12"]]));
    },
  } as unknown as StockLookup;
  return { asked, read: new StockCheckReader(workflow, directory, stock) };
}

describe("stockCheckStands", () => {
  it("stands while the check is open, before the PI, and while the short-stock hold keeps the order", () => {
    expect(stockCheckStands(snapshot())).toBe(true);
    expect(
      stockCheckStands(
        snapshot({ status: "StockChecked", stockCoversOrder: true }),
      ),
    ).toBe(true);
    expect(
      stockCheckStands(
        snapshot({
          status: "OnHold",
          holds: ["stock"],
          stockCoversOrder: false,
        }),
      ),
    ).toBe(true);
  });

  it("does not stand once the order has moved on, or for a hold that is not the stock's", () => {
    expect(stockCheckStands(snapshot({ status: "Received" }))).toBe(false);
    expect(stockCheckStands(snapshot({ status: "AwaitingPayment" }))).toBe(
      false,
    );
    expect(
      stockCheckStands(snapshot({ status: "OnHold", holds: ["payment"] })),
    ).toBe(false);
  });
});

describe("StockCheckReader.of", () => {
  it("gives an open check each line's item and quantity beside its available stock, with no price", async () => {
    const { asked, read } = reader(snapshot());
    const check = await read.of(ORDER);
    expect(asked).toEqual([["I-0001", "I-0404"]]);
    expect(check).toEqual({
      stockCoversOrder: null,
      lines: [
        {
          lineNo: 1,
          itemNo: "I-0001",
          description: "Synthetic dock",
          quantity: "40.000",
          availableStock: "12",
        },
        {
          lineNo: 2,
          itemNo: "I-0404",
          description: "Synthetic cable",
          quantity: "5.000",
          availableStock: null,
        },
      ],
      cancellable: false,
    });
    expect(JSON.stringify(check)).not.toContain("unitPrice");
  });

  it("carries the product manager's answer while the hold it raised stands", async () => {
    const { read } = reader(
      snapshot({ status: "OnHold", holds: ["stock"], stockCoversOrder: false }),
    );
    const check = await read.of(ORDER);
    expect(check?.stockCoversOrder).toBe(false);
    expect(check?.cancellable).toBe(true);
  });

  it("is not Support's to cancel while another hold keeps the order too", async () => {
    const { read } = reader(
      snapshot({
        status: "OnHold",
        holds: ["stock", "payment"],
        stockCoversOrder: false,
      }),
    );
    expect((await read.of(ORDER))?.cancellable).toBe(false);
  });

  it("is null for an order the machine does not run, or one past its check", async () => {
    expect(await reader(null).read.of(ORDER)).toBeNull();
    const moved = reader(
      snapshot({ status: "AwaitingPayment", stockCoversOrder: true }),
    );
    expect(await moved.read.of(ORDER)).toBeNull();
    expect(moved.asked).toEqual([]);
  });

  it("is null for an order the directory does not know", async () => {
    expect(await reader(snapshot()).read.of("SO-20261215-0099")).toBeNull();
  });
});
