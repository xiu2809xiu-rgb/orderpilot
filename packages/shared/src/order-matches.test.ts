import { describe, expect, it } from "vitest";
import {
  orderMatchesPath,
  orderMatchesResponseSchema,
  orderMatchRowSchema,
} from "./index.js";

const row = {
  kind: "item",
  lineNo: 1,
  printedNo: "I-0001",
  printedName: "Synthetic keyboard",
  matchedNo: null,
  matchedName: null,
  possibleMatches: [
    { no: "I-0002", name: "Synthetic keyboard", basis: "description" },
  ],
};

describe("the order matches schema", () => {
  it("the matches schema accepts a row with no matched record and refuses a row with an empty printed number", () => {
    expect(orderMatchRowSchema.safeParse(row).success).toBe(true);
    expect(
      orderMatchRowSchema.safeParse({ ...row, printedNo: "" }).success,
    ).toBe(false);
  });

  it("the matches schema carries no price field", () => {
    const keys = Object.keys(orderMatchRowSchema.shape).sort();
    expect(keys).toEqual([
      "kind",
      "lineNo",
      "matchedName",
      "matchedNo",
      "possibleMatches",
      "printedName",
      "printedNo",
    ]);
    const parsed = orderMatchesResponseSchema.parse({
      data: { orderNo: "SO-0001", rows: [{ ...row, unitPrice: "9.00" }] },
    });
    expect(Object.keys(parsed.data.rows[0] ?? {})).not.toContain("unitPrice");
  });

  it("has a path that names the order", () => {
    expect(orderMatchesPath("SO-0001")).toBe("/api/v1/orders/SO-0001/matches");
  });
});
