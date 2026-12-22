import { createHash } from "node:crypto";
import { AS_OF, createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "./demo.js";
import { layoutForCustomer } from "./facts-data.js";
import {
  generateHoldoutFiles,
  HOLDOUT_PER_LAYOUT,
  pickHoldout,
} from "./holdout.js";
import { PO_LAYOUTS } from "./model.js";

const dataset = createSyntheticDataset({ referenceDate: AS_OF });

describe("the hold-out POs of the accuracy harness", () => {
  const picked = pickHoldout(dataset);

  it("has exactly the same number of orders for each of the four layouts", () => {
    for (const layout of PO_LAYOUTS) {
      const count = picked.filter((f) => {
        const order = dataset.orders.find((o) => o.header.no === f.orderNo);
        return (
          order !== undefined &&
          layoutForCustomer(order.header.sellToCustomerNo) === layout
        );
      }).length;
      expect(count, layout).toBe(HOLDOUT_PER_LAYOUT);
    }
    expect(picked).toHaveLength(PO_LAYOUTS.length * HOLDOUT_PER_LAYOUT);
  });

  it("never uses an order that a demo file already uses, and no order twice", () => {
    const demo = new Set(DEMO_FILES.map((f) => f.orderNo));
    const orders = picked.map((f) => f.orderNo);
    expect(orders.filter((o) => demo.has(o))).toEqual([]);
    expect(new Set(orders).size).toBe(orders.length);
  });

  it("makes the same bytes twice, so a run on any day scores the same documents", async () => {
    const hash = async (): Promise<string> => {
      const files = await generateHoldoutFiles(2);
      const sum = createHash("sha256");
      for (const file of files) sum.update(file.name).update(file.bytes);
      return sum.digest("hex");
    };
    expect(await hash()).toBe(await hash());
  }, 120_000);

  it("is the same 40 PO PDFs and 40 JSONs as on main before the type documents were added", async () => {
    // The hash was taken on main (e20b05e4) before any hold-out code changed.
    // The figure of the fields (984 of them) depends on these bytes, so a change
    // to the PO picker or the PO renderer must show up here first.
    const files = await generateHoldoutFiles();
    expect(files).toHaveLength(80);
    const sum = createHash("sha256");
    for (const file of files) sum.update(file.name).update(file.bytes);
    expect(sum.digest("hex")).toBe(
      "58620bbcb253305c1a8b3f985dd6b3aa42ea3d2e1ce5349e1be10ad115a89ed5",
    );
  }, 120_000);
});
