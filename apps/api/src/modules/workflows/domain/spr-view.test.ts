import {
  ROLES,
  sprDetailSchema,
  type UnmaskedSprDetail,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { toSprView } from "./spr-view.js";

// Synthetic: a made-up SPR, vendor, item and figures.
const SPR: UnmaskedSprDetail = {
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
  fields: [
    {
      key: "quantity",
      label: "Quantity",
      value: "98.00",
      origin: "suggested",
      required: true,
    },
  ],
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
  passedTo: null,
  decision: null,
};

const SEES_COST = [
  "PRODUCT_MANAGER",
  "APPROVER",
  "FINANCE",
  "MANAGEMENT",
] as const;
const HIDDEN = { masked: true, value: null, reason: "price" };

describe("an SPR's cost and amount, as the person asking may see them (#382)", () => {
  it("hides both from every role that does not see the item cost, with the reason, and sends no figure", () => {
    const hiddenFrom = ROLES.filter(
      (role) => !(SEES_COST as readonly string[]).includes(role),
    );
    // Support and the Auditor see selling prices, and still not this.
    expect(hiddenFrom).toEqual(
      expect.arrayContaining(["SUPPORT", "AUDITOR", "SYSTEM_ADMIN"]),
    );
    for (const role of hiddenFrom) {
      const view = toSprView(SPR, role);
      expect(view.unitCost, role).toMatchObject(HIDDEN);
      expect(view.amount, role).toMatchObject(HIDDEN);
      const text = JSON.stringify(view);
      expect(text, role).not.toContain("16.52");
      expect(text, role).not.toContain("1618.96");
      expect(sprDetailSchema.safeParse(view).success, role).toBe(true);
    }
  });

  it("shows both to the roles that see the item cost, and keeps everything else as it was", () => {
    for (const role of SEES_COST) {
      const view = toSprView(SPR, role);
      expect(view.unitCost, role).toMatchObject({
        field: "item.unitCost",
        masked: false,
        value: "16.52",
      });
      expect(view.amount, role).toMatchObject({
        masked: false,
        value: "1618.96",
      });
      // With the plain figures put back, it is the SPR as it was.
      expect(
        { ...view, unitCost: SPR.unitCost, amount: SPR.amount },
        role,
      ).toEqual(SPR);
    }
  });

  it("masks with the role of the person asking, never the requester's", () => {
    // The requester is a product manager, who sees costs; Support does not.
    expect(SPR.requestedBy.role).toBe("PRODUCT_MANAGER");
    expect(toSprView(SPR, "SUPPORT").amount).toMatchObject(HIDDEN);
  });

  it("treats a missing or unknown role as nobody, who sees no figure", () => {
    for (const [label, viewer] of [
      ["missing", undefined],
      ["null", null],
      ["empty", ""],
      ["not a role", "OWNER"],
      ["an object", { role: "APPROVER" }],
    ] as const) {
      const view = toSprView(SPR, viewer);
      expect(view.unitCost, label).toMatchObject(HIDDEN);
      expect(view.amount, label).toMatchObject(HIDDEN);
    }
  });

  it("leaves the SPR it was given alone", () => {
    const before = structuredClone(SPR);
    toSprView(SPR, "SUPPORT");
    expect(SPR).toEqual(before);
  });
});
