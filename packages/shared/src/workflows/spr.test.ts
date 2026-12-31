import { describe, expect, it } from "vitest";
import {
  SPR_STAGES,
  sprBasisSchema,
  sprDetailSchema,
  unmaskedSprDetailSchema,
} from "./spr.js";

// Synthetic: a made-up SPR, vendor, item and figures.
const SPR = {
  ref: { recordNo: "SPR-20261102-0001", navisionNo: null },
  orderNo: "SO-0003",
  requestedBy: { name: "Synthetic product manager", role: "PRODUCT_MANAGER" },
  requestedAt: "2026-11-02T02:00:00.000Z",
  vendor: { no: "V-0001", name: "Synthetic vendor" },
  item: { no: "I-0008", description: "Synthetic power bank" },
  quantity: "98.00",
  unitCost: "16.52",
  amount: "1618.96",
  currencyCode: "USD",
  basis: {
    ordered: "120",
    inventory: "20",
    qtyOnSalesOrder: "20",
    qtyOnPurchOrder: "22",
    availableStock: "22.00",
    shortfall: "98.00",
    runRate3m: "41.7",
    monthsOfCover: "0.5",
  },
  fields: [],
  approver: {
    displayName: "Synthetic approver",
    setup: {
      userId: "00000000-0000-4000-8000-000000000385",
      approverId: null,
      salesAmountApprovalLimit: "0.00",
      purchaseAmountApprovalLimit: "0.00",
      unlimitedSalesApproval: true,
      unlimitedPurchaseApproval: true,
      substituteUserId: null,
    },
  },
  substituteName: null,
  escalatesToName: null,
  decision: null,
};

const hidden = {
  field: "item.unitCost",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};

describe("the SPR contract (#382)", () => {
  it("keeps the cost and the amount plain for the server only, and sends them as masked fields", () => {
    const plain = unmaskedSprDetailSchema.parse(SPR);
    expect(plain.unitCost).toBe("16.52");
    expect(plain.amount).toBe("1618.96");
    // A plain figure in what the route sends is the leak, so it fails to parse.
    expect(sprDetailSchema.safeParse(SPR).success).toBe(false);
    const sent = sprDetailSchema.parse({
      ...SPR,
      unitCost: hidden,
      amount: hidden,
    });
    expect(sent.unitCost).toEqual(hidden);
    expect(sent.amount).toEqual(hidden);
  });

  it("takes neither figure plain on its own, and keeps the quantity, which is no money", () => {
    for (const key of ["unitCost", "amount"] as const) {
      const other = key === "unitCost" ? "amount" : "unitCost";
      expect(
        sprDetailSchema.safeParse({ ...SPR, [other]: hidden }).success,
        key,
      ).toBe(false);
    }
    expect(
      sprDetailSchema.parse({ ...SPR, unitCost: hidden, amount: hidden })
        .quantity,
    ).toBe("98.00");
  });
});

describe("an SPR with no order behind it (#251, point 1)", () => {
  const NO_ORDER = { ...SPR.basis, ordered: null, shortfall: null };

  it("is raised from stock and run rate alone, so nothing was ordered or short", () => {
    const parsed = unmaskedSprDetailSchema.parse({
      ...SPR,
      orderNo: null,
      basis: NO_ORDER,
    });
    expect(parsed.orderNo).toBeNull();
    expect(parsed.basis).toEqual(NO_ORDER);
  });

  it("takes both figures of an order or neither, never one alone", () => {
    expect(sprBasisSchema.safeParse(SPR.basis).success).toBe(true);
    for (const half of [
      { ...SPR.basis, ordered: null },
      { ...SPR.basis, shortfall: null },
    ]) {
      expect(sprBasisSchema.safeParse(half).success).toBe(false);
    }
  });

  it("still needs the stock figures, which are what it is raised from", () => {
    for (const key of ["inventory", "availableStock", "runRate3m"] as const) {
      expect(
        sprBasisSchema.safeParse({ ...NO_ORDER, [key]: null }).success,
        key,
      ).toBe(false);
    }
  });

  it("keeps the samples' three stages and names each new step", () => {
    expect(SPR_STAGES).toEqual([
      "suggested",
      "with-coordinator",
      "with-approvers",
      "decided",
      "handed-back",
      "ordered",
      "withdrawn",
    ]);
  });
});
