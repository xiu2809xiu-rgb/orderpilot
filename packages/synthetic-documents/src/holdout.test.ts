import { createHash } from "node:crypto";
import { AS_OF, createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { DEMO_FILES } from "./demo.js";
import { layoutForCustomer } from "./facts-data.js";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
  HOLDOUT_PER_KIND,
  HOLDOUT_PER_LAYOUT,
  pickHoldout,
  pickHoldoutTypes,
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

describe("the hold-out PIs, packing lists and invoices of the type figure", () => {
  const picked = pickHoldoutTypes(dataset);
  const stems = (kind: string): string[] =>
    picked.filter((f) => f.kind === kind).map((f) => f.stem);

  it("has five of each kind, and these fifteen stems, the lowest SO numbers with no planted scenario", () => {
    expect(HOLDOUT_PER_KIND).toBe(5);
    const last = ["0002", "0003", "0004", "0005", "0006"];
    expect(stems("PROFORMA_INVOICE")).toEqual(
      last.map((n) => `holdout-pi-so-${n}`),
    );
    expect(stems("PACKING_LIST")).toEqual(
      last.map((n) => `holdout-pl-so-${n}`),
    );
    expect(stems("SALES_INVOICE")).toEqual(
      last.map((n) => `holdout-inv-so-${n}`),
    );
    expect(picked).toHaveLength(15);
  });

  it("uses one rule for the three kinds: a document of that kind, no demo order, no planted scenario", () => {
    const demo = new Set(DEMO_FILES.map((f) => f.orderNo));
    for (const file of picked) {
      const order = dataset.orders.find((o) => o.header.no === file.orderNo);
      expect(order?.scenario.kind, file.stem).toBe("none");
      expect(
        order?.documents.some((d) => d.type === file.kind),
        file.stem,
      ).toBe(true);
      expect(demo.has(file.orderNo), file.stem).toBe(false);
    }
  });

  it("skips an order with a planted scenario, even when its number is the lowest", () => {
    // The lowest five carry no scenario in today's data, so the rule is tried
    // on a copy in which SO-0002 has one.
    const planted = {
      ...dataset,
      orders: dataset.orders.map((o) =>
        o.header.no === "SO-0002"
          ? {
              ...o,
              scenario: { kind: "pi-price-mismatch" } as typeof o.scenario,
            }
          : o,
      ),
    };
    const stems = pickHoldoutTypes(planted).map((f) => f.stem);
    expect(stems).not.toContain("holdout-pi-so-0002");
    expect(stems).not.toContain("holdout-pl-so-0002");
    expect(stems).not.toContain("holdout-inv-so-0002");
    expect(stems).toContain("holdout-pi-so-0007");
  });

  it("never takes a stem of the PO hold-out, which the field harness loads with its fields", () => {
    for (const file of picked) {
      expect(file.stem.startsWith("holdout-po-"), file.stem).toBe(false);
    }
  });

  it("makes the same bytes twice, and the PDFs and JSONs of the 15 documents", async () => {
    const hash = async (): Promise<string> => {
      const files = await generateHoldoutTypeFiles();
      expect(files).toHaveLength(30);
      const sum = createHash("sha256");
      for (const file of files) sum.update(file.name).update(file.bytes);
      return sum.digest("hex");
    };
    expect(await hash()).toBe(await hash());
  }, 120_000);

  it("leaves the PO generator as it was: one per layout is still four PDFs and four JSONs", async () => {
    const files = await generateHoldoutFiles(1);
    expect(files).toHaveLength(8);
    expect(files.every((f) => f.name.startsWith("holdout-po-"))).toBe(true);
  }, 120_000);

  it("states the true type in each JSON, as the type figure reads it", async () => {
    const files = await generateHoldoutTypeFiles(1);
    const types = files
      .filter((f) => f.name.endsWith(".json"))
      .map(
        (f) =>
          (
            JSON.parse(new TextDecoder().decode(f.bytes)) as {
              documentType: string;
            }
          ).documentType,
      );
    expect(types).toEqual([
      "PROFORMA_INVOICE",
      "PACKING_LIST",
      "SALES_INVOICE",
    ]);
  }, 120_000);
});
