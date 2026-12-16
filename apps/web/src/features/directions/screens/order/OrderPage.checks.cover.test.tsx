import { within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  checksTabHooks,
  checksWith,
  price,
  quantity,
  unitPricePlace,
  type Check,
} from "./checksTabTestKit";
import { isPriceCheck, printsMoney } from "./priceChecks";

checksTabHooks();

/**
 * The cards of the Checks tab (#441) carry money in more places than the one
 * row they replaced: the line under a card's title, the line of a single
 * mismatch and a cell of a table (#457). These checks are shaped as the sample
 * data sends them (`mock-samples.ts`), and each one names the single reason
 * the cover has to hide it.
 */
const poNumber = {
  type: "CUSTOMER_PO",
  number: "PO-LK-4100",
  label: "Customer PO",
  shortLabel: "PO",
} as const;

const businessCentral = {
  type: "BUSINESS_CENTRAL",
  label: "Business Central",
  shortLabel: "BC",
  number: null,
} as const;

const notebookLine = {
  fromItemNo: "I-0035",
  fromDescription: "Lenovo Notebook 14-inch",
  fromQuantity: "10",
  toItemNo: "I-0035",
  toDescription: "Lenovo Notebook 14-inch",
  toQuantity: "10",
  matched: true,
  action: null,
} as const;

/** A price check by its words, with a line under its title that prints the amount. */
const poAgainstPi: Check = {
  ...price,
  id: "po-pi",
  ruleId: "mock.doc.po-pi",
  ruleLabel: "Customer PO against Proforma Invoice (sample result)",
  outcome: "pass",
  expected: "5800.78",
  actual: "5800.78",
  evidence: [
    { ...unitPricePlace, location: "header: total", value: "5800.78" },
  ],
  group: "document-cross-check",
  pair: {
    from: poNumber,
    to: {
      type: "PROFORMA_INVOICE",
      number: "PI-20261007-0001",
      label: "Proforma Invoice",
      shortLabel: "PI",
    },
  },
  summary: "USD 5800.78 · 3 Items",
  lines: [{ ...notebookLine, fromPrice: "377.43", toPrice: "377.43" }],
};

/** A price check whose line says no figure: the pending copy of the sample data. */
const piAgainstInvoice: Check = {
  ...poAgainstPi,
  id: "pi-si",
  ruleId: "mock.doc.pi-si",
  ruleLabel: "Proforma Invoice against Sales Invoice (sample result)",
  outcome: "pending",
  pair: {
    from: {
      type: "PROFORMA_INVOICE",
      number: "PI-20261007-0001",
      label: "Proforma Invoice",
      shortLabel: "PI",
    },
    to: {
      type: "SALES_INVOICE",
      number: null,
      label: "Sales Invoice",
      shortLabel: "SI",
    },
  },
  summary: "Missing Sales Invoice file",
  lines: undefined,
};

/** A check that counts: nothing in it is about money. */
const poAgainstPl: Check = {
  ...quantity,
  id: "po-pl",
  ruleId: "mock.doc.po-pl",
  ruleLabel: "Customer PO against Packing List (sample result)",
  outcome: "pass",
  expected: "62",
  actual: "62",
  evidence: [
    {
      documentId: "po",
      documentType: "CUSTOMER_PO",
      location: "lines: total quantity",
      value: "62",
    },
  ],
  group: "document-cross-check",
  pair: {
    from: poNumber,
    to: {
      type: "PACKING_LIST",
      number: "PL-0001",
      label: "Packing List",
      shortLabel: "PL",
    },
  },
  summary: "62 units · 3 Items",
  lines: [{ ...notebookLine, fromPrice: null, toPrice: null }],
};

/** One line short on the packing list: a single mismatch that counts. */
const shortShipped: Check = {
  ...poAgainstPl,
  id: "po-pl-short",
  outcome: "fail",
  summary: undefined,
  mismatches: [
    {
      fromLabel: "PO",
      fromValue: "20",
      toLabel: "PL",
      toValue: "18",
      note: "I-0007 short shipped",
      unit: "plain",
    },
  ],
};

/** Not a price check by any of its words, and one of its rows prints the amount. */
const customerRecord: Check = {
  ...quantity,
  id: "customer",
  ruleId: "mock.bc.customer-record",
  ruleLabel: "Customer Record against Business Central (sample result)",
  outcome: "pass",
  expected: "Galvera Office Systems (Pvt) Ltd",
  actual: "GALVERA OFFICE SYSTEMS (PVT) LTD",
  tolerance: { label: "Exact match on the number", value: "0" },
  evidence: [
    {
      documentId: "po",
      documentType: "CUSTOMER_PO",
      location: "header: sell-to customer",
      value: "C-0022",
    },
  ],
  group: "business-central-verification",
  pair: {
    from: {
      type: "BUSINESS_CENTRAL",
      label: "Customer Record",
      shortLabel: "PO",
      number: "C-0022",
    },
    to: businessCentral,
  },
  summary: "Galvera Office Systems (Pvt) Ltd · 30 DAYS",
  fields: [
    {
      label: "Account & Credit Standing",
      fromValue: "C-0022 · USD 5800.78",
      toValue: "C-0022 · Active (Within limit)",
      matched: true,
      action: null,
    },
    {
      label: "Payment Terms",
      fromValue: "30 DAYS",
      toValue: "30 DAYS",
      matched: true,
      action: null,
    },
  ],
  fieldColumns: {
    label: "Field",
    from: "On PO-LK-4100",
    to: "In Business Central",
  },
};

/** The same check over its limit: one mismatch, not in money by its unit, whose value prints the amount. */
const overLimit: Check = {
  ...customerRecord,
  id: "customer-over",
  outcome: "fail",
  statusLabel: "Over limit",
  chipKind: "destructive",
  summary: undefined,
  mismatches: [
    {
      fromLabel: "PO",
      fromValue: "C-0022 · USD 5800.78",
      toLabel: "BC",
      toValue: "Over limit",
      note: "C-0022 exceeds its credit limit",
      unit: "plain",
    },
  ],
};

/** A price check with one mismatch in money. */
const oneMismatch: Check = {
  ...price,
  id: "catalog",
  ruleId: "mock.bc.item-catalog",
  ruleLabel:
    "Item Catalog and Unit Pricing against Business Central (sample result)",
  outcome: "fail",
  expected: "1592.90",
  actual: "1592.90",
  evidence: [
    { ...unitPricePlace, location: "item I-0017: unit price", value: "159.29" },
  ],
  group: "business-central-verification",
  statusLabel: "1 mismatch",
  chipKind: "warning",
  pair: {
    from: {
      type: "BUSINESS_CENTRAL",
      label: "Item Catalog & Unit Pricing",
      shortLabel: "PO",
      number: null,
    },
    to: businessCentral,
  },
  mismatches: [
    {
      fromLabel: "PO",
      fromValue: "159.29",
      toLabel: "BC",
      toValue: "160.15",
      note: "I-0017 unit price variance",
      unit: "money",
    },
  ],
  lineValue: "price",
  lines: [
    {
      fromItemNo: "I-0017",
      fromDescription: "Dell Monitor 24-inch Plus",
      fromQuantity: null,
      fromPrice: "159.29",
      toItemNo: "I-0017",
      toDescription: "Dell Monitor 24-inch Plus",
      toQuantity: null,
      toPrice: "160.15",
      matched: false,
      action: "Apply BC Price",
    },
  ],
};

/** A price check whose one mismatch names two price lists: no figure, and not money by its unit. */
const priceListMismatch: Check = {
  ...oneMismatch,
  id: "catalog-list",
  lines: undefined,
  mismatches: [
    {
      fromLabel: "PO",
      fromValue: "Retail 2026",
      toLabel: "BC",
      toValue: "Dealer 2026",
      note: "price list differs",
      unit: "plain",
    },
  ],
};

/** The customer check with the amount on the Business Central side of its one mismatch. */
const limitOnTheOtherSide: Check = {
  ...overLimit,
  id: "customer-limit",
  mismatches: [
    {
      fromLabel: "PO",
      fromValue: "C-0022",
      toLabel: "BC",
      toValue: "Limit USD 5000",
      note: "C-0022 exceeds its credit limit",
      unit: "plain",
    },
  ],
};

/**
 * Checks no sample sends yet, each with money where only one rule of the cover
 * can catch it: none of their words says price, cost, amount or total.
 */
const plainWords = {
  ...poAgainstPl,
  ruleId: "mock.doc.plain",
  ruleLabel: "Customer PO against Packing List (sample result)",
  summary: undefined,
  lines: undefined,
} satisfies Check;

/** Its line under the title prints an amount. */
const plainWithMoneyLine: Check = {
  ...plainWords,
  id: "plain-line",
  summary: "Freight USD 120 · 3 Items",
};

/** Its one mismatch is in money by its unit, and its values print whole numbers. */
const plainWithMoneyMismatch: Check = {
  ...plainWords,
  id: "plain-mismatch",
  outcome: "fail",
  mismatches: [
    {
      fromLabel: "PO",
      fromValue: "120",
      toLabel: "PL",
      toValue: "135",
      note: "freight differs",
      unit: "money",
    },
  ],
};

/** Its line table carries prices. */
const plainWithPriceLines: Check = {
  ...plainWords,
  id: "plain-lines",
  lines: [{ ...notebookLine, fromPrice: "377.43", toPrice: "377.43" }],
};

/** It has no table of its own, so the old row is drawn, and its figures print money. */
const plainWithMoneyRow: Check = {
  ...plainWords,
  id: "plain-row",
  expected: "USD 120",
  actual: "USD 135",
};

/** A price check with a field table whose values print no figure with decimals. */
const priceFields: Check = {
  ...oneMismatch,
  id: "price-fields",
  mismatches: undefined,
  lines: undefined,
  summary: undefined,
  fields: [
    {
      label: "Price list",
      fromValue: "Retail 2026",
      toValue: "Dealer 2026",
      matched: false,
      action: null,
    },
  ],
};

/** A check that is not about money, with the amount in the second value of a row. */
const moneyInSecondValue: Check = {
  ...customerRecord,
  id: "customer-second",
  fields: [
    {
      label: "Credit used",
      fromValue: "C-0022",
      toValue: "USD 5800.78 of 20000.00",
      matched: true,
      action: null,
    },
  ],
};

/** A figure with decimals, or one after a currency, anywhere in a card, drawn or folded away. */
const A_FIGURE = /\d\.\d{2}|USD \d/;

const mismatchLine = (card: HTMLElement): HTMLElement => {
  const line = card.querySelector<HTMLElement>(".od-check-mismatch");
  if (!line) throw new Error("No mismatch line");
  return line;
};

/** One card, as a role whose prices are masked sees it. */
async function maskedCard(check: Check, title: RegExp): Promise<HTMLElement> {
  const { byRule } = await checksWith("WAREHOUSE", [check], { masked: true });
  return byRule(title);
}

describe("what the cover's checks are, before what it does with them", () => {
  it("has price checks and checks that are not, as each test below needs", () => {
    for (const check of [
      poAgainstPi,
      piAgainstInvoice,
      oneMismatch,
      priceListMismatch,
      priceFields,
    ]) {
      expect(isPriceCheck(check), check.id).toBe(true);
    }
    for (const check of [
      poAgainstPl,
      shortShipped,
      customerRecord,
      overLimit,
      limitOnTheOtherSide,
      plainWithMoneyLine,
      plainWithMoneyMismatch,
      plainWithPriceLines,
      plainWithMoneyRow,
      moneyInSecondValue,
    ]) {
      expect(isPriceCheck(check), check.id).toBe(false);
    }
    // The values of the mismatch that is money by its unit alone print none,
    // and neither do the names of the two price lists.
    for (const text of ["120", "135", "Retail 2026", "Dealer 2026", "C-0022"]) {
      expect(printsMoney(text), text).toBe(false);
    }
  });
});

describe("the cover on the check cards, for a role whose prices are masked", () => {
  it("covers the line under a price check's title, with the mask and its reason", async () => {
    const card = await maskedCard(poAgainstPi, /Proforma Invoice/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(card).not.toHaveTextContent("3 Items");
    expect(
      within(card).getAllByText(
        /Hidden: prices are for roles that work with pricing/,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("covers a price check's line even when it prints no figure", async () => {
    const card = await maskedCard(piAgainstInvoice, /Sales Invoice/);
    expect(card).not.toHaveTextContent("Missing Sales Invoice file");
    expect(within(card).getAllByText("Hidden").length).toBeGreaterThan(0);
  });

  it("covers a line that prints money under a check that is not about money", async () => {
    const card = await maskedCard(plainWithMoneyLine, /Packing List/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(card).not.toHaveTextContent("Freight");
    expect(within(card).getAllByText("Hidden")).toHaveLength(1);
  });

  it("covers both values of a price check's single mismatch, and keeps its count and its note", async () => {
    const card = await maskedCard(oneMismatch, /Item Catalog/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(mismatchLine(card)).toHaveTextContent(
      "1 mismatch: I-0017 unit price variance",
    );
  });

  it("covers a single mismatch whose value prints the amount, in a check that is not about money", async () => {
    const card = await maskedCard(overLimit, /Customer Record/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(mismatchLine(card)).toHaveTextContent(
      "1 mismatch: C-0022 exceeds its credit limit",
    );
  });

  it("covers a price check's single mismatch even when its values print no figure", async () => {
    const card = await maskedCard(priceListMismatch, /Item Catalog/);
    expect(mismatchLine(card)).toHaveTextContent(
      "1 mismatch: price list differs",
    );
    expect(card).not.toHaveTextContent("Retail 2026");
    expect(card).not.toHaveTextContent("Dealer 2026");
  });

  it("covers a single mismatch whose second value prints the amount", async () => {
    const card = await maskedCard(limitOnTheOtherSide, /Customer Record/);
    expect(mismatchLine(card)).toHaveTextContent(
      "1 mismatch: C-0022 exceeds its credit limit",
    );
    expect(mismatchLine(card)).not.toHaveTextContent("5000");
  });

  it("covers a single mismatch that is money by its unit alone", async () => {
    const card = await maskedCard(plainWithMoneyMismatch, /Packing List/);
    expect(mismatchLine(card)).toHaveTextContent("1 mismatch: freight differs");
    expect(mismatchLine(card)).not.toHaveTextContent("120");
    expect(mismatchLine(card)).not.toHaveTextContent("135");
  });

  it("still shows both values of a single mismatch that counts", async () => {
    const card = await maskedCard(shortShipped, /Packing List/);
    expect(mismatchLine(card)).toHaveTextContent("PO: 20");
    expect(mismatchLine(card)).toHaveTextContent("PL: 18");
    expect(mismatchLine(card)).toHaveTextContent("I-0007 short shipped");
  });

  it("covers the one cell that prints money in a check that is not about money", async () => {
    const card = await maskedCard(customerRecord, /Customer Record/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    // The cell beside it, and the rows that hold no money, are still read.
    expect(card).toHaveTextContent("C-0022 · Active (Within limit)");
    expect(card).toHaveTextContent("30 DAYS");
    expect(card).toHaveTextContent(
      "Galvera Office Systems (Pvt) Ltd · 30 DAYS",
    );
    expect(within(card).getAllByText("Hidden")).toHaveLength(1);
  });

  it("covers money in the second value of a row as well", async () => {
    const card = await maskedCard(moneyInSecondValue, /Customer Record/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(card).toHaveTextContent("Credit used");
    expect(within(card).getAllByText("Hidden")).toHaveLength(1);
  });

  it("covers every value of a price check's field table, with or without a figure", async () => {
    const card = await maskedCard(priceFields, /Item Catalog/);
    expect(card).not.toHaveTextContent("Retail 2026");
    expect(card).not.toHaveTextContent("Dealer 2026");
    expect(card).toHaveTextContent("Price list");
    expect(within(card).getAllByText("Hidden")).toHaveLength(2);
  });

  it("covers the price cells of a line table whatever the check is called, and leaves its quantities", async () => {
    const card = await maskedCard(plainWithPriceLines, /Packing List/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(within(card).getAllByText("Hidden")).toHaveLength(2);
    expect(within(card).getAllByText("10")).toHaveLength(2);
  });

  it("covers a figure that prints money in the old row of a check that is not about money", async () => {
    const card = await maskedCard(plainWithMoneyRow, /Packing List/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(within(card).getAllByText("Hidden")).toHaveLength(2);
    // The tolerance beside them is a count, and stays.
    expect(card).toHaveTextContent(
      "Quantity difference in units (sample value): 0",
    );
  });

  it("leaves a check that counts as it is", async () => {
    const card = await maskedCard(poAgainstPl, /Packing List/);
    expect(card).toHaveTextContent("62 units · 3 Items");
    expect(within(card).queryByText("Hidden")).toBeNull();
  });
});

describe("the check cards, for a role that works with pricing", () => {
  it("shows every one of those figures, each in its own place", async () => {
    const { byRule } = await checksWith(
      "SUPPORT",
      [poAgainstPi, oneMismatch, customerRecord],
      { masked: false },
    );
    expect(byRule(/Proforma Invoice/)).toHaveTextContent(
      "USD 5800.78 · 3 Items",
    );
    // The line under the title, not only the table below it.
    const line = mismatchLine(byRule(/Item Catalog/));
    expect(line).toHaveTextContent("159.29");
    expect(line).toHaveTextContent("160.15");
    expect(line).toHaveTextContent("I-0017 unit price variance");
    const customer = byRule(/Customer Record/);
    expect(customer).toHaveTextContent("C-0022 · USD 5800.78");
    expect(within(customer).queryByText("Hidden")).toBeNull();
  });

  it("shows the over-limit line with the amount", async () => {
    const { byRule } = await checksWith("SUPPORT", [overLimit], {
      masked: false,
    });
    const line = mismatchLine(byRule(/Customer Record/));
    expect(line).toHaveTextContent("C-0022 · USD 5800.78");
    expect(line).toHaveTextContent("Over limit");
  });
});

describe("what makes a text one that prints money", () => {
  it("reads a figure with two decimals", () => {
    for (const text of [
      "USD 5800.78 · 3 Items",
      "C-0022 · USD 5800.78",
      "159.29",
      "5,800.78",
      "0.00",
      // It fails closed: a weight or a size with two decimals is read as money.
      "12.50 kg",
      "Supermicro Server SSD 1.92 TB",
    ]) {
      expect(printsMoney(text), text).toBe(true);
    }
  });

  it("reads a figure after a currency code or a currency sign, with or without a space", () => {
    for (const text of [
      "USD 5800",
      "USD5800",
      "SGD12",
      "Freight USD 120",
      "$5,800",
      "S$ 120",
      "€ 40",
    ]) {
      expect(printsMoney(text), text).toBe(true);
    }
  });

  it("leaves counts, names, numbers of documents and the names of items alone", () => {
    for (const text of [
      "62 units · 3 Items",
      "30 DAYS",
      "50% ADVANCE",
      "PO-LK-4100",
      "PI-20261007-0001",
      "AWB-DEMO-000100",
      "C-0022 · Active (Within limit)",
      "Galvera Office Systems (Pvt) Ltd",
      "I-0017 unit price variance",
      "12 (-8)",
      // Three capitals before a figure are not a currency.
      "Toshiba SSD 1 TB NVMe",
      "Hikvision NVR 32-Channel",
      "TeamGroup DDR5 Memory 16 GB Gen 2",
      "Vertiv UPS 1500 VA",
      "Lenovo Notebook 15.6-inch Business",
      // A code with no figure after it, and a figure with one decimal.
      "USD",
      "1.5",
      "",
    ]) {
      expect(printsMoney(text), text).toBe(false);
    }
  });

  it("answers no for a text that is not there", () => {
    expect(printsMoney(null)).toBe(false);
    expect(printsMoney(undefined)).toBe(false);
  });
});
