import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import type { DocumentKind } from "./model.js";
import { datesOf } from "./pinned.js";

// The kinds whose printed date is the day the set says they were made.
const MADE_ON: readonly DocumentKind[] = [
  "PROFORMA_INVOICE",
  "PACKING_LIST",
  "SALES_INVOICE",
];

describe("the date a document prints", () => {
  it("is the Singapore day of a document received at the start of the reference date", () => {
    const reference = "2026-12-10";
    // 00:00 on 10 Dec in Singapore, where the set places what happened today.
    const start = "2026-12-09T16:00:00.000Z";
    const data = createSyntheticDataset({ referenceDate: reference });
    const madeToday = data.orders.flatMap((order) =>
      order.documents
        .filter((doc) => doc.receivedAt === start)
        .flatMap((doc) => {
          const kind = MADE_ON.find((one) => one === doc.type);
          return kind ? [{ order, kind }] : [];
        }),
    );
    expect(madeToday.length).toBeGreaterThan(0);
    for (const { order, kind } of madeToday) {
      expect(datesOf(order, kind, 30).issueDate, order.header.no).toBe(
        reference,
      );
    }
  });
});
