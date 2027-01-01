import { ROLES, sprDraftSchema } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { storedDraft } from "../testing/stored-draft.contract.js";
import { sprDraftDetailOf } from "./spr-draft-detail.js";
import type { SprNames } from "./spr-row.js";

const names: SprNames = {
  items: new Map([
    [
      "I-0001",
      {
        description: "Synthetic Monitor 27-inch",
        partNumber: "SYN-ZZ0001",
        brand: "Synthetic",
      },
    ],
  ]),
  vendors: new Map([["V-0001", "Synthetic Vendor Pte Ltd"]]),
};
const money = (value: string) => ({
  field: "item.unitCost",
  classification: "confidential",
  masked: false,
  value,
  reason: null,
});

describe("one draft of an SPR, as a role may see it", () => {
  it("says what is asked for, what it comes to, and the stock it is raised from", () => {
    const detail = sprDraftDetailOf(storedDraft(), names, "PRODUCT_MANAGER");
    expect(detail).toEqual({
      recordNo: "SPR-20261108-0001",
      state: "draft",
      item: {
        no: "I-0001",
        description: "Synthetic Monitor 27-inch",
        partNumber: "SYN-ZZ0001",
        brand: "Synthetic",
      },
      vendor: { no: "V-0001", name: "Synthetic Vendor Pte Ltd" },
      quantity: "150",
      unitCost: money("12.34"),
      amount: money("1851.00"),
      currencyCode: "USD",
      reason: "Two months of stock are left",
      needBy: "2026-11-22",
      stock: {
        inventory: "84",
        qtyOnSalesOrder: "30",
        qtyOnPurchOrder: "20",
        // 84 on hand, 30 of them promised, 20 on their way.
        availableStock: "74.00",
        // 126 in three months are 42 a month, and 84 on hand last two of them.
        cover: {
          state: "lasts",
          monthsOfCover: "2.0",
          sold3m: "126",
          runRate3m: "42.0",
        },
        readAt: "2026-11-08T03:00:00.000Z",
      },
      version: 1,
      createdAt: "2026-11-08T02:00:00.000Z",
      updatedAt: "2026-11-08T03:00:00.000Z",
    });
    expect(sprDraftSchema.parse(detail)).toEqual(detail);
  });

  it.each([
    ["unread", null, { sold3m: null, runRate3m: null }],
    ["unsold", "0", { sold3m: "0", runRate3m: "0.0" }],
    ["new", "9", { sold3m: "9", runRate3m: "3.0" }],
  ] as const)(
    "says '%s' instead of a figure that nobody can give, and why",
    (cover, sold3m, sales) => {
      const { stock } = storedDraft().stored;
      const detail = sprDraftDetailOf(
        storedDraft({ stock: { ...stock, cover, sold3m } }),
        names,
        "PRODUCT_MANAGER",
      );
      expect(detail.stock.cover).toEqual({
        state: cover,
        monthsOfCover: null,
        ...sales,
      });
      expect(sprDraftSchema.parse(detail)).toEqual(detail);
    },
  );

  it("holds the cost and the amount nowhere for a role that may not see them", () => {
    const sees = ROLES.filter(
      (role) => !sprDraftDetailOf(storedDraft(), names, role).unitCost.masked,
    );
    expect(sees).toEqual([
      "PRODUCT_MANAGER",
      "APPROVER",
      "FINANCE",
      "MANAGEMENT",
    ]);
    for (const role of ROLES.filter((one) => !sees.includes(one))) {
      const detail = sprDraftDetailOf(storedDraft(), names, role);
      expect(detail.amount.masked, role).toBe(true);
      expect(JSON.stringify(detail), role).not.toMatch(/12\.34|1851/);
    }
  });

  it("is void with the figures of its last save", () => {
    const detail = sprDraftDetailOf(
      storedDraft({ captureState: "void", reason: "", needBy: null }),
      names,
      "SUPPORT",
    );
    expect(detail).toMatchObject({ state: "void", reason: "", needBy: null });
    expect(detail.stock.inventory).toBe("84");
  });
});
