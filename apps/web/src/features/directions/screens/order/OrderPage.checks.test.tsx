import { render, screen, within } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { CheckResult, Role } from "@orderpilot/shared";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { loadNamespaces, stubApi } from "../orders/ordersTestKit";
import { ChecksTab } from "./ChecksTab";
import { OrderPage } from "./OrderPage";
import { renderWithToasts, stubTimeline } from "./orderPageTestKit";
import { isPriceCheck, printsMoney } from "./priceChecks";

/**
 * The Checks tab for a role whose prices are masked. The tracker sends every
 * check's expected and actual values as plain text (issue #291), so the page
 * covers a price check with the mask when the order's own amount came back
 * masked, and still shows a quantity.
 */
const ORDER = "SO-0069";

type Check = CheckResult;

const unitPricePlace = {
  documentId: "po",
  documentType: "CUSTOMER_PO",
  location: "item I-0075: unit price",
  value: "61.20",
} as const;

const price: Check = {
  id: "price",
  ruleId: "mock.sample-price",
  ruleLabel: "Unit price on the PI against the PO (sample result)",
  orderNo: ORDER,
  outcome: "fail",
  expected: "61.20",
  actual: "64.80",
  tolerance: {
    label: "Price difference in USD (sample value)",
    value: "0.00",
  },
  evidence: [
    unitPricePlace,
    {
      documentId: "pi",
      documentType: "PROFORMA_INVOICE",
      location: "item I-0075: unit price",
      value: "64.80",
    },
  ],
  checkedAt: "2026-11-20T01:00:00.000Z",
};

const quantity: Check = {
  ...price,
  id: "quantity",
  ruleId: "mock.sample-quantity",
  ruleLabel: "Packing list quantity against the PO (sample result)",
  expected: "120",
  actual: "108",
  tolerance: {
    label: "Quantity difference in units (sample value)",
    value: "0",
  },
  evidence: [
    {
      documentId: "po",
      documentType: "CUSTOMER_PO",
      location: "item I-0217: quantity",
      value: "120",
    },
  ],
};

beforeAll(async () => {
  await loadNamespaces();
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * The order's Checks tab, as one role sees it. `noRecord` has the Orders API
 * answer 404 for the order while the tracker still knows it: the page has the
 * checks but not the order's own amount.
 */
async function checksWith(
  role: Role,
  checks: readonly Check[],
  options: { masked: boolean; noRecord?: boolean },
) {
  useSessionStore.setState({ status: "active", session: sessionFor(role) });
  stubApi({
    masked: options.masked,
    specs: [
      {
        orderNo: ORDER,
        customerNo: "C-0005",
        customerName: "Alpha Traders",
        status: {
          code: "sample-pi-to-send",
          label: "Proforma invoice to send",
        },
        ownerRole: "SUPPORT",
        value: "1000.00",
        orderedDaysAgo: 5,
        shipInDays: 9,
      },
    ],
  });
  // The kit types a check's document as a plain string; the page reads the shared type.
  stubTimeline((timeline) => ({ ...timeline, checks: [...checks] }));
  if (options.noRecord) {
    const inner = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url,
          "http://localhost",
        ).pathname;
        return /\/orders\/SO-[\w-]+$/.test(path) && !path.includes("/tracker/")
          ? Promise.resolve(
              new Response(
                JSON.stringify({
                  error: {
                    code: "NOT_FOUND",
                    message: "x",
                    details: null,
                    traceId: "trace-404",
                  },
                }),
                {
                  status: 404,
                  headers: { "Content-Type": "application/json" },
                },
              ),
            )
          : inner(input, init);
      }),
    );
  }
  renderWithToasts(
    <OrderPage orderNo={ORDER} />,
    `/orders/${ORDER}?tab=checks`,
  );
  const panel = await screen.findByRole("tabpanel", { name: /^Checks/ });
  const rows = await within(panel).findAllByRole("listitem");
  const byRule = (label: RegExp) => {
    const row = rows.find((item) => label.test(item.textContent));
    if (!row) throw new Error("No check row");
    return row;
  };
  return { panel, byRule };
}

/** The order's Checks tab, as one role sees it, with a price check and a quantity check. */
async function checksAs(role: Role, masked: boolean) {
  const { panel, byRule } = await checksWith(role, [price, quantity], {
    masked,
  });
  return {
    panel,
    price: byRule(/^.*Unit price/),
    quantity: byRule(/Packing list quantity/),
  };
}

describe("the Checks tab of a role whose prices are masked", () => {
  it("shows the mask and its reason, and no figure, for a price check", async () => {
    const { panel, price: row } = await checksAs("WAREHOUSE", true);
    expect(row).not.toHaveTextContent(/61\.20|64\.80/);
    expect(panel.textContent).not.toMatch(/61\.20|64\.80/);
    // The mask is the page's own, with its reason for a screen reader and the tooltip.
    expect(
      within(row).getAllByText(
        /Hidden: prices are for roles that work with pricing/,
      ).length,
    ).toBeGreaterThan(0);
    expect(within(row).getAllByText("Hidden").length).toBeGreaterThan(0);
    // The words that say what was compared stay.
    expect(row).toHaveTextContent("Price difference in USD (sample value)");
  });

  it("still shows a quantity check's figures", async () => {
    const { quantity: row } = await checksAs("WAREHOUSE", true);
    expect(row).toHaveTextContent("120");
    expect(row).toHaveTextContent("108");
    expect(row).toHaveTextContent(
      "Quantity difference in units (sample value)",
    );
  });

  it("shows a role that works with pricing the prices", async () => {
    const { price: row } = await checksAs("SUPPORT", false);
    expect(row).toHaveTextContent("61.20");
    expect(row).toHaveTextContent("64.80");
  });
});

describe("what makes a check a price check", () => {
  it("reads the rule id, or the place the check read", () => {
    expect(isPriceCheck(price)).toBe(true);
    expect(
      isPriceCheck({ ...price, ruleId: "rule.unit-cost", evidence: [] }),
    ).toBe(true);
    expect(
      isPriceCheck({
        ...quantity,
        ruleId: "rule.other",
        evidence: [{ ...unitPricePlace, location: "header: total amount" }],
      }),
    ).toBe(true);
    expect(isPriceCheck(quantity)).toBe(false);
    expect(
      isPriceCheck({
        ...quantity,
        ruleId: "mock.sample-customer-no",
        evidence: [],
      }),
    ).toBe(false);
  });
});

const invoiceTotal: Check = {
  ...price,
  id: "total",
  ruleId: "rule.pi-total",
  ruleLabel: "Invoice total against the PI",
  expected: "7344.00",
  actual: "7776.00",
  tolerance: { label: "Difference allowed", value: "5.00" },
  evidence: [{ ...unitPricePlace, location: "header: total" }],
};

const totalQuantity: Check = {
  ...quantity,
  id: "total-quantity",
  ruleId: "rule.total-quantity",
  ruleLabel: "Total quantity against the PO",
  expected: "480",
  actual: "432",
  evidence: [{ ...unitPricePlace, location: "header: total quantity" }],
};

describe("a cover that fails closed", () => {
  it("covers a check on a total for a role whose prices are masked", async () => {
    const { byRule } = await checksWith(
      "WAREHOUSE",
      [invoiceTotal, totalQuantity],
      { masked: true },
    );
    const row = byRule(/Invoice total/);
    expect(row).not.toHaveTextContent(/7344|7776/);
    expect(within(row).getAllByText("Hidden").length).toBeGreaterThan(0);
  });

  it("shows a total quantity, which is a count and not money", async () => {
    const { byRule } = await checksWith(
      "WAREHOUSE",
      [invoiceTotal, totalQuantity],
      { masked: true },
    );
    const row = byRule(/Total quantity/);
    expect(row).toHaveTextContent("480");
    expect(row).toHaveTextContent("432");
  });

  it("covers a price check when the order's record has not answered", async () => {
    const { byRule, panel } = await checksWith("WAREHOUSE", [price, quantity], {
      masked: false,
      noRecord: true,
    });
    expect(byRule(/Unit price/)).not.toHaveTextContent(/61\.20|64\.80/);
    expect(panel.textContent).not.toMatch(/61\.20|64\.80/);
    expect(byRule(/Packing list quantity/)).toHaveTextContent("108");
  });

  it("shows Support every figure, a total included", async () => {
    const { byRule } = await checksWith("SUPPORT", [invoiceTotal, price], {
      masked: false,
    });
    expect(byRule(/Invoice total/)).toHaveTextContent("7344.00");
    expect(byRule(/Invoice total/)).toHaveTextContent("7776.00");
    expect(byRule(/Unit price/)).toHaveTextContent("64.80");
  });
});

describe("what makes a check a money check, in the words of the check", () => {
  it("reads the label, the tolerance label and the place, in any case", () => {
    const plain: Check = {
      ...quantity,
      ruleId: "rule.x",
      ruleLabel: "Check",
      evidence: [],
    };
    expect(isPriceCheck({ ...plain, ruleLabel: "Unit PRICE on the PI" })).toBe(
      true,
    );
    expect(
      isPriceCheck({
        ...plain,
        tolerance: { label: "Cost difference", value: "1" },
      }),
    ).toBe(true);
    expect(
      isPriceCheck({
        ...plain,
        evidence: [{ ...unitPricePlace, location: "header: Total" }],
      }),
    ).toBe(true);
    expect(isPriceCheck(totalQuantity)).toBe(false);
    // The word value does not make a check a money check.
    expect(isPriceCheck(quantity)).toBe(false);
  });
});

describe("the PO version a check ran on", () => {
  const draw = (currentPoVersionNo: number | null, checks: Check[]) =>
    render(
      <ChecksTab
        checks={checks}
        priceMask={null}
        typedHere={false}
        currentPoVersionNo={currentPoVersionNo}
      />,
    );

  it("shows 'Ran on PO version N' only when the result holds it", () => {
    draw(2, [
      { ...quantity, poVersionNo: 2 },
      { ...price, id: "p2" },
    ]);
    expect(screen.getByText("Ran on PO version 2")).toBeVisible();
    expect(screen.getAllByText(/Ran on PO version/)).toHaveLength(1);
  });

  it("shows 'PO version not recorded' for a result with none on an order above version 1", () => {
    const view = draw(2, [quantity]);
    expect(screen.getByText("PO version not recorded")).toBeVisible();
    view.unmount();
    // Version 1, a draft and a sample have nothing to say about it.
    for (const current of [1, null]) {
      const again = draw(current, [quantity]);
      expect(screen.queryByText(/PO version/)).toBeNull();
      again.unmount();
    }
  });

  it("says typed-in orders are not checked, including every PO version, for a revised order", () => {
    const view = render(
      <ChecksTab
        checks={[]}
        priceMask={null}
        typedHere
        currentPoVersionNo={2}
      />,
    );
    expect(
      screen.getByText(
        "Orders typed in here are not checked, and that includes every PO version of this order. Checks run on documents that have been read.",
      ),
    ).toBeVisible();
    view.rerender(
      <ChecksTab
        checks={[]}
        priceMask={null}
        typedHere
        currentPoVersionNo={1}
      />,
    );
    expect(
      screen.getByText(
        "Orders typed in here are not checked. Checks run on documents that have been read.",
      ),
    ).toBeVisible();
  });
});

/**
 * The cards of the Checks tab (#441) carry money in more places than the one
 * row they replaced: the line under a card's title, the line of a single
 * mismatch and a cell of a field table (#457). These checks are shaped as the
 * sample data sends them.
 */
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
    from: {
      type: "CUSTOMER_PO",
      number: "PO-LK-4100",
      label: "Customer PO",
      shortLabel: "PO",
    },
    to: {
      type: "PROFORMA_INVOICE",
      number: "PI-20261007-0001",
      label: "Proforma Invoice",
      shortLabel: "PI",
    },
  },
  summary: "USD 5800.78 · 3 Items",
  lines: [
    {
      fromItemNo: "I-0035",
      fromDescription: "Lenovo Notebook 14-inch",
      fromQuantity: "10",
      fromPrice: "377.43",
      toItemNo: "I-0035",
      toDescription: "Lenovo Notebook 14-inch",
      toQuantity: "10",
      toPrice: "377.43",
      matched: true,
      action: null,
    },
  ],
};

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
    from: {
      type: "CUSTOMER_PO",
      number: "PO-LK-4100",
      label: "Customer PO",
      shortLabel: "PO",
    },
    to: {
      type: "PACKING_LIST",
      number: "PL-0001",
      label: "Packing List",
      shortLabel: "PL",
    },
  },
  summary: "62 units · 3 Items",
  lines: [
    {
      fromItemNo: "I-0035",
      fromDescription: "Lenovo Notebook 14-inch",
      fromQuantity: "10",
      fromPrice: null,
      toItemNo: "I-0035",
      toDescription: "Lenovo Notebook 14-inch",
      toQuantity: "10",
      toPrice: null,
      matched: true,
      action: null,
    },
  ],
};

const businessCentral = {
  type: "BUSINESS_CENTRAL",
  label: "Business Central",
  shortLabel: "BC",
  number: null,
} as const;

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

/** A figure with two decimals anywhere in a card, drawn or folded away. */
const A_FIGURE = /\d\.\d{2}/;

describe("the cover on the check cards, for a role whose prices are masked", () => {
  it("covers the line under a price check's title, with the mask and its reason", async () => {
    const { byRule } = await checksWith("WAREHOUSE", [poAgainstPi], {
      masked: true,
    });
    const card = byRule(/Proforma Invoice/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(card).not.toHaveTextContent("3 Items");
    expect(
      within(card).getAllByText(
        /Hidden: prices are for roles that work with pricing/,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("covers both values of a single mismatch, and keeps its count and its note", async () => {
    const { byRule } = await checksWith("WAREHOUSE", [oneMismatch], {
      masked: true,
    });
    const card = byRule(/Item Catalog/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    expect(card).toHaveTextContent("1 mismatch: I-0017 unit price variance");
  });

  it("covers the one cell that prints money in a check that is not about money", async () => {
    const { byRule } = await checksWith("WAREHOUSE", [customerRecord], {
      masked: true,
    });
    const card = byRule(/Customer Record/);
    expect(card.textContent).not.toMatch(A_FIGURE);
    // The cell beside it, and the rows that hold no money, are still read.
    expect(card).toHaveTextContent("C-0022 · Active (Within limit)");
    expect(card).toHaveTextContent("30 DAYS");
    expect(card).toHaveTextContent(
      "Galvera Office Systems (Pvt) Ltd · 30 DAYS",
    );
    expect(within(card).getAllByText("Hidden")).toHaveLength(1);
  });

  it("leaves a check that counts as it is", async () => {
    const { byRule } = await checksWith("WAREHOUSE", [poAgainstPl], {
      masked: true,
    });
    const card = byRule(/Packing List/);
    expect(card).toHaveTextContent("62 units · 3 Items");
    expect(within(card).queryByText("Hidden")).toBeNull();
  });

  it("shows a role that works with pricing every one of those figures", async () => {
    const { byRule } = await checksWith(
      "SUPPORT",
      [poAgainstPi, oneMismatch, customerRecord],
      { masked: false },
    );
    expect(byRule(/Proforma Invoice/)).toHaveTextContent(
      "USD 5800.78 · 3 Items",
    );
    const catalog = byRule(/Item Catalog/);
    expect(catalog).toHaveTextContent("159.29");
    expect(catalog).toHaveTextContent("160.15");
    expect(byRule(/Customer Record/)).toHaveTextContent("C-0022 · USD 5800.78");
  });
});

describe("what makes a text one that prints money", () => {
  it("reads a figure with two decimals, or a figure after a currency code", () => {
    for (const text of [
      "USD 5800.78 · 3 Items",
      "C-0022 · USD 5800.78",
      "159.29",
      "5,800.78",
      "USD 5800",
      "SGD12",
    ]) {
      expect(printsMoney(text), text).toBe(true);
    }
    for (const text of [
      "62 units · 3 Items",
      "30 DAYS",
      "PO-LK-4100",
      "PI-20261007-0001",
      "AWB-DEMO-000100",
      "C-0022 · Active (Within limit)",
      "Galvera Office Systems (Pvt) Ltd",
      "I-0017 unit price variance",
      "",
    ]) {
      expect(printsMoney(text), text).toBe(false);
    }
    expect(printsMoney(null)).toBe(false);
    expect(printsMoney(undefined)).toBe(false);
  });
});
