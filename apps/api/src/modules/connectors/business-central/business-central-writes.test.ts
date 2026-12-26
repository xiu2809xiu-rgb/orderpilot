import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { WriteFailure } from "../domain/writable-connector.js";
import type { PurchaseOrderReceive } from "../writes/domain/write-command.js";
import {
  receivePurchaseOrder,
  type WriteContext,
} from "./business-central-writes.js";

interface Line {
  lineObjectNumber: string;
  quantity: number;
  receivedQuantity: number;
  directUnitCost: number;
}

/** One order as the other system holds it, with states the mock cannot make: a line received in part. */
function orderWith(lines: readonly Line[]) {
  const posted: string[] = [];
  const context: WriteContext = {
    companyUrl: "https://bc.example.test/companies(1)",
    post: <T>(url: string): Promise<T> => {
      posted.push(url);
      return Promise.resolve(null as T);
    },
    readAll: <T>(url: string, schema: z.ZodType<T>): Promise<T[]> => {
      const rows = url.endsWith("/purchaseOrderLines")
        ? lines
        : [{ id: "o-1", number: "PO-0001", vendorNumber: "V-0001" }];
      return Promise.resolve(rows.map((row) => schema.parse(row)));
    },
  };
  const receive = (
    shown: PurchaseOrderReceive["expected"]["lines"],
  ): Promise<unknown> =>
    receivePurchaseOrder(
      context,
      {
        operation: "purchase-order.receive",
        purchaseOrderNo: "PO-0001",
        expected: { vendorNo: "V-0001", lines: shown },
      },
      (no) => `number eq '${no}'`,
    );
  return { posted, receive };
}

const line = (over: Partial<Line> = {}): Line => ({
  lineObjectNumber: "I-0001",
  quantity: 10,
  receivedQuantity: 0,
  directUnitCost: 12.5,
  ...over,
});

const differs = { outcome: "rejected", code: "expected-differs" };

describe("receiving an order", () => {
  it("compares what is still to come, not what was ordered", async () => {
    const { posted, receive } = orderWith([line({ receivedQuantity: 6 })]);
    const whole = receive([
      { itemNo: "I-0001", quantity: "10", unitCost: "12.5" },
    ]);
    await expect(whole).rejects.toBeInstanceOf(WriteFailure);
    await expect(whole).rejects.toMatchObject(differs);
    expect(posted).toEqual([]);
    await receive([{ itemNo: "I-0001", quantity: "4", unitCost: "12.5" }]);
    expect(posted).toHaveLength(1);
  });

  it("leaves out a line that was received in full", async () => {
    const { posted, receive } = orderWith([
      line(),
      line({ lineObjectNumber: "I-0002", quantity: 5, receivedQuantity: 5 }),
    ]);
    await receive([{ itemNo: "I-0001", quantity: "10", unitCost: "12.50" }]);
    expect(posted).toHaveLength(1);
  });

  it("adds fractions exactly: 0.1 and 0.2 of one item are the 0.3 that was shown", async () => {
    const { posted, receive } = orderWith([
      line({ quantity: 0.1 }),
      line({ quantity: 0.2 }),
    ]);
    await receive([{ itemNo: "I-0001", quantity: "0.3", unitCost: "12.5" }]);
    expect(posted).toHaveLength(1);
  });

  it("keeps one item at two costs apart, and refuses a cost that changed since the approval", async () => {
    const { posted, receive } = orderWith([
      line({ quantity: 6 }),
      line({ quantity: 4, directUnitCost: 1250 }),
    ]);
    await expect(
      receive([{ itemNo: "I-0001", quantity: "10", unitCost: "12.5" }]),
    ).rejects.toMatchObject(differs);
    expect(posted).toEqual([]);
    await receive([
      { itemNo: "I-0001", quantity: "4", unitCost: "1250" },
      { itemNo: "I-0001", quantity: "6", unitCost: "12.5" },
    ]);
    expect(posted).toHaveLength(1);
  });
});
