import type { SprRow } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { sprColumns } from "./sprColumns";
import { MASKED, PAGE_WORDS, sprRow } from "./sprsTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

const columnsOf = (onPhone: boolean) =>
  sprColumns(i18n.getFixedT("en", "sprs"), null, onPhone);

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

  it("leaves out what nobody knows", () => {
    const row = sprRow(1, {
      state: "approved",
      held: null,
      item: { no: "I-0999", description: null, partNumber: null, brand: null },
      vendor: { no: "V-0099", name: null },
      currencyCode: "SGD",
    });
    expect(written(row)).toMatchObject({
      Item: "I-0999",
      Status: "Approved",
      Amount: "SGD 1,980.00",
      Vendor: "V-0099",
      Brand: null,
    });
  });
});
