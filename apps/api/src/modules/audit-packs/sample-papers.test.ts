import { createHash } from "node:crypto";
import {
  createSyntheticDataset,
  type OrderDocument,
} from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { SamplePapers } from "./sample-papers.js";
import { linesOn } from "./testing/pack-reading.contract.js";

const dataset = createSyntheticDataset();
const paperOf = (type: OrderDocument["type"]): OrderDocument => {
  const all = dataset.orders
    .flatMap((order) => order.documents)
    .filter((one) => one.type === type);
  // A permit is only expected in the set, so none has a number.
  const found = all.find((one) => one.number !== null) ?? all[0];
  if (!found) throw new Error(`The set has a ${type}`);
  return found;
};
const hash = (bytes: Uint8Array | null | undefined) =>
  createHash("sha256")
    .update(bytes ?? "")
    .digest("hex");

describe("the file of a sample's paper", () => {
  it.each([
    "CUSTOMER_PO",
    "PROFORMA_INVOICE",
    "PACKING_LIST",
    "SALES_INVOICE",
  ] as const)(
    "is drawn for a %s, with the number that the app shows",
    async (type) => {
      const paper = paperOf(type);
      const file = new SamplePapers().fileOf(dataset, paper);
      const bytes = await file?.read();
      if (!bytes) throw new Error("It is drawn");
      expect(file?.extension).toBe("pdf");
      expect((await linesOn(bytes)).flat().join("\n")).toContain(paper.number);
    },
  );

  it.each([
    "AWB",
    "BILL_OF_LADING",
    "PAYMENT_ADVICE",
    "IMPORT_PERMIT",
  ] as const)("is none for a %s, which nobody can draw", (type) => {
    expect(new SamplePapers().fileOf(dataset, paperOf(type))).toBeNull();
  });

  it("is drawn once, and anew for the set of another day", async () => {
    const papers = new SamplePapers();
    const paper = paperOf("PROFORMA_INVOICE");
    const first = await papers.fileOf(dataset, paper)?.read();
    // The very same bytes: it was kept.
    expect(await papers.fileOf(dataset, paper)?.read()).toBe(first);
    const tomorrow = createSyntheticDataset({ referenceDate: "2026-11-03" });
    const next = await papers.fileOf(tomorrow, paper)?.read();
    expect(hash(next)).not.toBe(hash(first));
  });
});
