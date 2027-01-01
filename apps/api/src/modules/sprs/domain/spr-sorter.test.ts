import type { SprRow, SprState } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { sprRowOf } from "./spr-row.js";
import { sortSprs } from "./spr-sorter.js";

const NAMES = {
  items: new Map([
    ["I-1", { description: "Beta", partNumber: "P-1", brand: "Synthetic" }],
    ["I-2", { description: "Alpha", partNumber: "P-2", brand: "Synthetic" }],
    ["I-3", { description: "Gamma", partNumber: "P-3", brand: "Synthetic" }],
    ["I-4", { description: "Stick 8 GB", partNumber: "P-4", brand: "S" }],
    ["I-5", { description: "Stick 64 GB", partNumber: "P-5", brand: "S" }],
    ["I-6", { description: "Stick 8 GB", partNumber: "P-6", brand: "S" }],
  ]),
  vendors: new Map([
    ["V-1", "Zeta Vendor"],
    ["V-2", "Eta Vendor"],
    ["V-3", "Theta Vendor"],
    ["V-4", "Eta Vendor"],
  ]),
};

function row(
  no: number,
  state: SprState,
  patch: {
    since?: string;
    requestedAt?: string | null;
    itemNo?: string;
    vendorNo?: string;
    quantity?: string;
    unitCost?: string;
    needBy?: string | null;
  } = {},
  role: "PRODUCT_MANAGER" | "SUPPORT" = "PRODUCT_MANAGER",
): SprRow {
  const { since, ...rest } = patch;
  return sprRowOf(
    {
      recordNo: `SPR-20261108-${String(9000 + no)}`,
      source: "sample",
      state,
      held: since ? { by: "APPROVER", since } : null,
      itemNo: "I-1",
      vendorNo: "V-1",
      quantity: "10",
      unitCost: "1.00",
      currencyCode: "USD",
      requestedBy: "Synthetic Manager",
      requestedAt: "2026-11-08T03:00:00.000Z",
      needBy: "2026-11-22",
      purchaseOrderNo: null,
      orderNo: "SO-0012",
      ...rest,
    },
    NAMES,
    role,
  );
}

const numbers = (rows: readonly SprRow[]) =>
  rows.map(({ recordNo }) => Number(recordNo.slice(-4)) - 9000);

describe("the order of the SPR list until somebody sorts it", () => {
  it("puts what waits first, the longest wait on top, and what waits for nobody after it", () => {
    const rows = [
      row(1, "ordered", { requestedAt: "2026-11-01T03:00:00.000Z" }),
      row(2, "approved", { requestedAt: "2026-10-01T03:00:00.000Z" }),
      row(3, "with-approvers", { since: "2026-11-07T03:00:00.000Z" }),
      row(4, "ordered", { requestedAt: "2026-11-05T03:00:00.000Z" }),
      row(5, "suggested", { since: "2026-11-02T03:00:00.000Z" }),
      row(6, "rejected", { since: "2026-11-09T03:00:00.000Z" }),
      row(7, "approved", { requestedAt: "2026-10-02T03:00:00.000Z" }),
    ];
    expect(numbers(sortSprs(rows, {}))).toEqual([5, 3, 6, 7, 2, 4, 1]);
    // A direction alone sorts nothing.
    expect(numbers(sortSprs(rows, { direction: "desc" }))).toEqual([
      5, 3, 6, 7, 2, 4, 1,
    ]);
  });

  it("puts one that waits for nobody after it, however early it stands on its way", () => {
    // The suggested SPR of a cancelled order is still there, and nobody holds it.
    const rows = [
      row(1, "suggested"),
      row(2, "rejected", { since: "2026-11-09T03:00:00.000Z" }),
    ];
    expect(numbers(sortSprs(rows, {}))).toEqual([2, 1]);
    expect(numbers(sortSprs(rows.toReversed(), {}))).toEqual([2, 1]);
  });

  it("breaks a tie by the number, whichever way the rows came", () => {
    const at = { since: "2026-11-07T03:00:00.000Z" };
    const rows = [
      row(12, "suggested", at),
      row(2, "with-approvers", at),
      row(31, "ordered"),
      row(4, "ordered"),
    ];
    expect(numbers(sortSprs(rows, {}))).toEqual([2, 12, 4, 31]);
    expect(numbers(sortSprs(rows.toReversed(), {}))).toEqual([2, 12, 4, 31]);
  });
});

describe("the order of the SPR list by a column", () => {
  it.each([
    ["recordNo", [1, 2, 3]],
    ["item", [2, 1, 3]],
    ["state", [3, 1, 2]],
    ["quantity", [1, 3, 2]],
    ["amount", [3, 2, 1]],
    ["needBy", [2, 3, 1]],
    ["vendor", [2, 3, 1]],
    ["requestedAt", [2, 1, 3]],
  ] as const)("%s, up and down", (sort, up) => {
    const rows = [
      row(1, "approved", {
        quantity: "9",
        unitCost: "100.00",
        needBy: "2026-12-10",
        requestedAt: "2026-11-02T03:00:00.000Z",
      }),
      row(2, "ordered", {
        itemNo: "I-2",
        vendorNo: "V-2",
        quantity: "100",
        unitCost: "2.00",
        needBy: "2026-11-30",
        requestedAt: "2026-11-01T03:00:00.000Z",
      }),
      row(3, "with-approvers", {
        since: "2026-11-07T03:00:00.000Z",
        itemNo: "I-3",
        vendorNo: "V-3",
        quantity: "20",
        unitCost: "1.00",
        needBy: "2026-12-01",
        requestedAt: "2026-11-03T03:00:00.000Z",
      }),
    ];
    expect(numbers(sortSprs(rows, { sort }))).toEqual(up);
    expect(numbers(sortSprs(rows, { sort, direction: "desc" }))).toEqual(
      up.toReversed(),
    );
  });

  it("puts one that nobody has asked for yet before the first request, and last the other way round", () => {
    const rows = [
      row(1, "ordered", { requestedAt: "2026-11-02T03:00:00.000Z" }),
      row(2, "suggested", { requestedAt: null }),
      row(3, "ordered", { requestedAt: "2026-11-01T03:00:00.000Z" }),
    ];
    expect(numbers(sortSprs(rows, { sort: "requestedAt" }))).toEqual([2, 3, 1]);
    expect(
      numbers(sortSprs(rows, { sort: "requestedAt", direction: "desc" })),
    ).toEqual([1, 3, 2]);
  });

  it("puts a draft without a day after every day, and first the other way round", () => {
    const rows = [
      row(1, "draft", { needBy: null }),
      row(2, "ordered", { needBy: "2027-12-31" }),
      row(3, "draft", { needBy: "2026-11-22" }),
    ];
    expect(numbers(sortSprs(rows, { sort: "needBy" }))).toEqual([3, 2, 1]);
    expect(
      numbers(sortSprs(rows, { sort: "needBy", direction: "desc" })),
    ).toEqual([1, 2, 3]);
  });

  it("goes by the status from a draft to an ordered one, with what was given up at the end", () => {
    const rows = [
      row(1, "void"),
      row(2, "ordered"),
      row(3, "suggested"),
      row(4, "draft"),
    ];
    expect(numbers(sortSprs(rows, { sort: "state" }))).toEqual([4, 3, 2, 1]);
  });

  it("counts in a name, so 8 GB comes before 64 GB", () => {
    const rows = [
      row(1, "ordered", { itemNo: "I-5" }),
      row(2, "ordered", { itemNo: "I-4" }),
    ];
    expect(numbers(sortSprs(rows, { sort: "item" }))).toEqual([2, 1]);
  });

  it("goes by the number where two items or two vendors have one name", () => {
    const rows = [
      row(1, "ordered", { itemNo: "I-6", vendorNo: "V-4" }),
      row(2, "ordered", { itemNo: "I-4", vendorNo: "V-2" }),
    ];
    for (const sort of ["item", "vendor"] as const)
      expect(numbers(sortSprs(rows, { sort }))).toEqual([2, 1]);
  });

  it("lists the same value in the list's own order, up and down", () => {
    const rows = [
      row(1, "ordered"),
      row(2, "with-approvers", { since: "2026-11-07T03:00:00.000Z" }),
      row(3, "suggested", { since: "2026-11-02T03:00:00.000Z" }),
    ];
    for (const direction of ["asc", "desc"] as const)
      expect(numbers(sortSprs(rows, { sort: "quantity", direction }))).toEqual([
        3, 2, 1,
      ]);
  });

  it("does not sort by an amount that the role may not see", () => {
    const rows = (["PRODUCT_MANAGER", "SUPPORT"] as const).map((role) => [
      row(1, "ordered", { unitCost: "5.00" }, role),
      row(2, "ordered", { unitCost: "9.00" }, role),
      row(3, "ordered", { unitCost: "7.00" }, role),
    ]);
    const [seen = [], hidden = []] = rows;
    const sort = { sort: "amount", direction: "desc" } as const;
    expect(numbers(sortSprs(seen, sort))).toEqual([2, 3, 1]);
    expect(numbers(sortSprs(hidden, sort))).toEqual([1, 2, 3]);
    expect(sortSprs(hidden, sort)).toEqual(sortSprs(hidden, {}));
  });
});
