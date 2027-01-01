import { describe, expect, it } from "vitest";
import { ConflictError } from "../../../common/domain-error.js";
import { stockSprOf, type SprSubmission } from "./stock-spr.js";

// Synthetic: a made-up item, vendor and figures.
const SUBMISSION: SprSubmission = {
  submissionNo: 1,
  submittedBy: {
    userId: "00000000-0000-4000-8000-0000000000a1",
    name: "Synthetic product manager",
    role: "PRODUCT_MANAGER",
  },
  submittedAt: new Date("2027-01-01T02:00:00.000Z"),
  item: { no: "I-0008", description: "Synthetic power bank" },
  vendor: { no: "V-0001", name: "Synthetic vendor" },
  quantity: "150",
  unitCost: "16.52",
  currencyCode: "USD",
  reason: "Half a month of cover left",
  neededBy: "2027-01-20",
  stock: {
    inventory: "20",
    qtyOnSalesOrder: "20",
    qtyOnPurchOrder: "22",
    runRate3m: "41.7",
    monthsOfCover: "0.5",
    readAt: new Date("2027-01-01T01:30:00.000Z"),
  },
  origins: { vendor: "default", quantity: "suggested", neededBy: "person" },
};

function refusalOf(changes: Partial<SprSubmission>): ConflictError {
  try {
    stockSprOf({ ...SUBMISSION, ...changes });
  } catch (error) {
    if (error instanceof ConflictError) return error;
    throw error;
  }
  throw new Error("Expected a refusal, and the SPR was taken");
}

describe("an SPR as it was submitted", () => {
  it("works its amount out from the quantity and the unit cost, to the cent", () => {
    expect(stockSprOf(SUBMISSION).amount).toBe("2478.00");
    expect(
      stockSprOf({ ...SUBMISSION, quantity: "3", unitCost: "0.335" }).amount,
    ).toBe("1.01");
  });

  it("keeps the stock it was raised from, what is available, and when that was read", () => {
    const spr = stockSprOf(SUBMISSION);
    expect(spr.basis).toEqual({
      ordered: null,
      inventory: "20",
      qtyOnSalesOrder: "20",
      qtyOnPurchOrder: "22",
      availableStock: "22.00",
      shortfall: null,
      runRate3m: "41.7",
      monthsOfCover: "0.5",
    });
    expect(spr.stockReadAt).toBe("2027-01-01T01:30:00.000Z");
  });

  it("keeps where each field came from, and names no cost among them", () => {
    const { origins } = stockSprOf(SUBMISSION);
    expect(origins).toEqual(SUBMISSION.origins);
    expect(Object.keys(origins)).not.toContain("unitCost");
  });

  it("starts with nobody having routed or decided it", () => {
    expect(stockSprOf(SUBMISSION)).toMatchObject({
      submissionNo: 1,
      submittedBy: SUBMISSION.submittedBy,
      submittedAt: "2027-01-01T02:00:00.000Z",
      routed: null,
      decision: null,
    });
  });

  it("takes an item that nothing was sold of, whose cover has no figure", () => {
    const stock = { ...SUBMISSION.stock, runRate3m: "0", monthsOfCover: null };
    expect(stockSprOf({ ...SUBMISSION, stock }).basis.monthsOfCover).toBeNull();
  });
});

describe("what a submission is refused for", () => {
  it.each(["0", "0.00", "-5", "", "many", "1e3"])(
    "a quantity of %j",
    (quantity) => {
      expect(refusalOf({ quantity }).message).toContain("above zero");
    },
  );

  // A negative cost makes a negative amount, which is under every limit.
  it.each(["0", "-16.52", "", "free"])("a unit cost of %j", (unitCost) => {
    expect(refusalOf({ unitCost }).message).toContain("no unit cost");
  });

  it("a cost in another currency, which the limits would read as US dollars", () => {
    expect(refusalOf({ currencyCode: "EUR" }).message).toContain("US dollars");
  });

  it("an amount too large to hold, or too small to be one", () => {
    expect(
      refusalOf({ quantity: "999999999999999", unitCost: "1000" }).code,
    ).toBe("CONFLICT");
    expect(refusalOf({ quantity: "0.01", unitCost: "0.01" }).code).toBe(
      "CONFLICT",
    );
  });

  it("no reason, or one of spaces", () => {
    expect(refusalOf({ reason: "   " }).message).toContain("why");
    expect(stockSprOf({ ...SUBMISSION, reason: "  Low  " }).reason).toBe("Low");
  });

  it.each([
    "inventory",
    "qtyOnSalesOrder",
    "qtyOnPurchOrder",
    "runRate3m",
    "monthsOfCover",
  ] as const)("a stock figure that is no number: %s", (key) => {
    const stock = { ...SUBMISSION.stock, [key]: "unknown" };
    expect(refusalOf({ stock }).message).toContain("stock figures");
  });

  it("never in words that hold a cost or an amount", () => {
    const refused: Partial<SprSubmission>[] = [
      { unitCost: "-16.52" },
      { unitCost: "1234.5678", quantity: "999999999999999" },
      { unitCost: "16.52", currencyCode: "EUR" },
      { unitCost: "16.52", quantity: "-150" },
    ];
    for (const changes of refused) {
      expect(refusalOf(changes).message).not.toMatch(/\d/);
    }
  });
});
