import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Role } from "@orderpilot/shared";
import type { ReactElement } from "react";
import { ChecksTab } from "./ChecksTab";
import {
  checksTabHooks,
  checksWith,
  ORDER,
  price,
  quantity,
  unitPricePlace,
  type Check,
} from "./checksTabTestKit";
import { renderWithToasts } from "./orderPageTestKit";
import { isPriceCheck } from "./priceChecks";
import { stubApi } from "../orders/ordersTestKit";

/** The tab needs a query client and a stubbed API, because its matches section asks for itself. */
function render(element: ReactElement) {
  stubApi();
  return renderWithToasts(element, "/");
}

/**
 * The Checks tab for a role whose prices are masked. The tracker sends every
 * check's expected and actual values as plain text (issue #291), so the page
 * covers a price check with the mask when the order's own amount came back
 * masked, and still shows a quantity.
 */
checksTabHooks();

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

describe("the box a check's table scrolls in", () => {
  const draw = (check: Check) =>
    render(
      <ChecksTab
        orderNo={ORDER}
        checks={[check]}
        priceMask={null}
        typedHere={false}
        currentPoVersionNo={null}
      />,
    );
  const pair = {
    from: {
      type: "CUSTOMER_PO",
      label: "Customer PO",
      shortLabel: "PO",
      number: "PO-AE-4261",
    },
    to: {
      type: "PACKING_LIST",
      label: "Packing list",
      shortLabel: "PL",
      number: "PL-0069",
    },
  };
  const line = {
    fromItemNo: "I-0217",
    fromDescription: "Wireless mouse",
    toItemNo: "I-0217",
    toDescription: "Wireless mouse",
    fromQuantity: "120",
    toQuantity: "108",
    fromPrice: null,
    toPrice: null,
    matched: false,
    action: null,
  };
  const field = {
    label: "Payment terms",
    fromValue: "30 days",
    toValue: "60 days",
    matched: false,
    action: null,
  };
  const cases: [kind: string, check: Check, name: string][] = [
    [
      "item by item",
      { ...quantity, pair, lines: [line] },
      "Customer PO and Packing list, side by side",
    ],
    [
      "field by field",
      { ...quantity, pair, fields: [field] },
      "Customer PO and Packing list, side by side",
    ],
    ["with one result", quantity, quantity.ruleLabel],
  ];

  // Wide tables scroll sideways on a phone. The shared box takes a tab stop
  // when it does, so a person with a keyboard reaches the last column.
  it.each(cases)("is the shared one, with a name: a table %s", (...given) => {
    const [, check, name] = given;
    draw(check);
    const region = screen.getByRole("region", { name });
    expect(region).toHaveClass("sr-region");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });
});

describe("the PO version a check ran on", () => {
  const draw = (currentPoVersionNo: number | null, checks: Check[]) =>
    render(
      <ChecksTab
        orderNo={ORDER}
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
        orderNo={ORDER}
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
    view.unmount();
    render(
      <ChecksTab
        orderNo={ORDER}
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
