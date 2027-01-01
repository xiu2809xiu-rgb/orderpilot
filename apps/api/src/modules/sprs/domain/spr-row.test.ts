import { ROLES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { found } from "../../master-data/domain/search.js";
import type { SprFacts } from "./spr-facts.js";
import { passes, sprRowOf, sprSearchFields, type SprNames } from "./spr-row.js";

const facts: SprFacts = {
  recordNo: "SPR-20261108-9001",
  source: "sample",
  state: "with-approvers",
  held: { by: "APPROVER", since: "2026-11-08T03:00:00.000Z" },
  itemNo: "I-0001",
  vendorNo: "V-0001",
  quantity: "150",
  unitCost: "12.34",
  currencyCode: "USD",
  requestedBy: "Synthetic Manager",
  requestedAt: "2026-11-08T03:00:00.000Z",
  needBy: "2026-11-22",
  purchaseOrderNo: null,
  orderNo: "SO-0012",
};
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

describe("a row of the SPR list", () => {
  it("names the item and the vendor, and works the amount out", () => {
    expect(sprRowOf(facts, names, "PRODUCT_MANAGER")).toEqual({
      recordNo: "SPR-20261108-9001",
      source: "sample",
      state: "with-approvers",
      held: { by: "APPROVER", since: "2026-11-08T03:00:00.000Z" },
      item: {
        no: "I-0001",
        description: "Synthetic Monitor 27-inch",
        partNumber: "SYN-ZZ0001",
        brand: "Synthetic",
      },
      vendor: { no: "V-0001", name: "Synthetic Vendor Pte Ltd" },
      quantity: "150",
      amount: {
        field: "item.unitCost",
        classification: "confidential",
        masked: false,
        value: "1851.00",
        reason: null,
      },
      currencyCode: "USD",
      requestedBy: "Synthetic Manager",
      requestedAt: "2026-11-08T03:00:00.000Z",
      needBy: "2026-11-22",
      purchaseOrderNo: null,
    });
  });

  it("writes the amount to the cent, also of a part of a unit", () => {
    // 2.5 times 12.34 is 30.85, and a third of a metre of it is 4.1092.
    for (const [quantity, amount] of [
      ["2.5", "30.85"],
      ["0.333", "4.11"],
    ] as const)
      expect(
        sprRowOf({ ...facts, quantity }, names, "PRODUCT_MANAGER").amount.value,
      ).toBe(amount);
  });

  it("keeps the numbers alone when master data has no such item or vendor", () => {
    const row = sprRowOf(
      facts,
      { items: new Map(), vendors: new Map() },
      "PRODUCT_MANAGER",
    );
    expect(row.item).toEqual({
      no: "I-0001",
      description: null,
      partNumber: null,
      brand: null,
    });
    expect(row.vendor).toEqual({ no: "V-0001", name: null });
    expect(sprSearchFields(row).text).toEqual([
      "SPR-20261108-9001",
      "I-0001",
      "V-0001",
    ]);
  });

  it("holds the cost nowhere for a role that may not see it", () => {
    const sees = ROLES.filter(
      (role) => !sprRowOf(facts, names, role).amount.masked,
    );
    expect(sees).toEqual([
      "PRODUCT_MANAGER",
      "APPROVER",
      "FINANCE",
      "MANAGEMENT",
    ]);
    for (const role of ROLES.filter((one) => !sees.includes(one))) {
      const text = JSON.stringify(sprRowOf(facts, names, role));
      expect(text, role).not.toContain("1851");
      expect(text, role).not.toContain("12.34");
    }
  });

  it("does not name the order that a sample covers: an SPR is raised from stock", () => {
    expect(JSON.stringify(sprRowOf(facts, names, "SUPPORT"))).not.toContain(
      "SO-0012",
    );
  });
});

describe("the filters and the search of the SPR list", () => {
  const row = sprRowOf(
    { ...facts, state: "ordered", held: null, purchaseOrderNo: "PO-0033" },
    names,
    "PRODUCT_MANAGER",
  );

  it("keep a row only when every filter that is set fits", () => {
    expect(passes(row, {})).toBe(true);
    const fits = { state: "ordered", brand: "Synthetic", vendorNo: "V-0001" };
    expect(passes(row, fits as never)).toBe(true);
    expect(passes(row, { ...fits, state: "approved" } as never)).toBe(false);
    expect(passes(row, { ...fits, brand: "Syn" } as never)).toBe(false);
    expect(passes(row, { ...fits, vendorNo: "V-000" } as never)).toBe(false);
  });

  it.each([
    "20261108-9001",
    "i-0001",
    "monitor",
    "zz0001",
    "v-0001",
    "vendor pte",
    "po-0033",
    "27-inch synthetic",
  ])("find it by %s", (search) => {
    expect(found([row], search, sprSearchFields)).toEqual([row]);
  });

  it("find it by no figure, so nobody can guess an amount through the box", () => {
    for (const figure of ["1851", "1851.00", "150", "12.34"])
      expect(found([row], figure, sprSearchFields), figure).toEqual([]);
  });
});
