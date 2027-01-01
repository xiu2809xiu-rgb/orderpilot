import { SPR_SORT_COLUMNS, type SprRow } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import type { MaskReason } from "@/components/common";
import i18n from "@/i18n";
import { sprColumns } from "./sprColumns";
import { DRAFT, MASKED, PAGE_WORDS, sprRow } from "./sprsTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

const columnsOf = (onPhone: boolean, amountReason: MaskReason | null = null) =>
  sprColumns(i18n.getFixedT("en", "sprs"), amountReason, onPhone);

/** What an export writes for a row, by the heading of each column. */
const written = (row: SprRow) =>
  Object.fromEntries(
    columnsOf(false).map(({ header, exportValue }) => [
      header,
      exportValue?.(row),
    ]),
  );

describe("the columns of the SPRs", () => {
  /** Which columns are there before a person has chosen any. */
  const shown = (onPhone: boolean) =>
    columnsOf(onPhone)
      .filter((column) => !column.defaultHidden)
      .map((column) => column.header);

  it("are six, and three on a phone, with the rest behind Columns", () => {
    expect(shown(false)).toEqual([
      "SPR",
      "Item",
      "Status",
      "Quantity",
      "Amount",
      "Needed by",
    ]);
    expect(shown(true)).toEqual(["SPR", "Item", "Status"]);
    expect(columnsOf(true)).toHaveLength(columnsOf(false).length);
  });

  it("can be sorted by when the server can, but not by an amount that is hidden", () => {
    const sortable = (reason: MaskReason | null) =>
      columnsOf(false, reason)
        .filter((column) => column.sortable)
        .map((column) => column.id)
        .toSorted();
    expect(sortable(null)).toEqual(SPR_SORT_COLUMNS.toSorted());
    expect(sortable("price")).toEqual(
      SPR_SORT_COLUMNS.filter((id) => id !== "amount").toSorted(),
    );
  });

  it("can all be hidden but the number, which is the way to the SPR", () => {
    expect(
      columnsOf(false)
        .filter((column) => column.hideable === false)
        .map((column) => column.id),
    ).toEqual(["recordNo"]);
  });

  it("say what a figure is, which sets its side and its digits", () => {
    expect(
      columnsOf(false).flatMap(({ id, kind }) => (kind ? [[id, kind]] : [])),
    ).toEqual([
      ["quantity", "number"],
      ["amount", "money"],
      ["needBy", "date"],
      ["requestedAt", "date"],
    ]);
  });
});

describe("an export of the SPRs", () => {
  it("writes everything in words, and the days so that a sheet can sort them", () => {
    // Half past midnight of the 20th in Singapore.
    expect(
      written(sprRow(1, { requestedAt: "2026-12-19T16:30:00.000Z" })),
    ).toEqual({
      SPR: "SPR-20261220-9001",
      Item: "I-0064 Asus Monitor 24-inch",
      Status: "Waiting for approval, Management approver since 20 Dec 2026",
      Quantity: 18,
      Amount: "USD 1,980.00",
      "Needed by": "2027-01-12",
      Vendor: "V-0003 Harbour Supply",
      Brand: "Asus",
      "Requested by": "Priya Nair",
      "Requested on": "2026-12-20",
    });
  });

  it("names the purchase order, and an amount that is hidden", () => {
    const ordered = sprRow(5, {
      state: "ordered",
      held: null,
      purchaseOrderNo: "PO-0033",
      amount: MASKED,
    });
    expect(written(ordered)).toMatchObject({
      Status: "Ordered, PO-0033",
      Amount: "Hidden",
    });
  });

  it("writes a draft with no day and nobody who asked", () => {
    expect(written(DRAFT)).toMatchObject({
      SPR: "SPR-20270101-0001",
      Status: "Draft, Product manager since 1 Jan 2027",
      "Needed by": null,
      "Requested by": null,
      "Requested on": null,
    });
    expect(written({ ...DRAFT, state: "void", held: null })).toMatchObject({
      Status: "Void",
    });
  });

  it("leaves out what nobody knows", () => {
    const row = sprRow(1, {
      // Its vendor PO is placed, and Business Central has no number for it yet.
      state: "ordered",
      held: null,
      item: { no: "I-0999", description: null, partNumber: null, brand: null },
      vendor: { no: "V-0099", name: null },
      currencyCode: "SGD",
      requestedBy: null,
      requestedAt: null,
    });
    expect(written(row)).toMatchObject({
      Item: "I-0999",
      Status: "Ordered",
      Amount: "SGD 1,980.00",
      Vendor: "V-0099",
      Brand: null,
      "Requested by": null,
      "Requested on": null,
    });
  });
});
