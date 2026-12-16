import { screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, vi } from "vitest";
import type { CheckResult, Role } from "@orderpilot/shared";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { loadNamespaces, stubApi } from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import { renderWithToasts, stubTimeline } from "./orderPageTestKit";

/**
 * What the tests of the order page's Checks tab share: the two checks of the
 * first cover (a price and a quantity), and the tab drawn as one role sees it.
 */
export const ORDER = "SO-0069";

export type Check = CheckResult;

export const unitPricePlace = {
  documentId: "po",
  documentType: "CUSTOMER_PO",
  location: "item I-0075: unit price",
  value: "61.20",
} as const;

export const price: Check = {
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

export const quantity: Check = {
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

/** The words, a clean browser store and no stubbed fetch left behind: each test file of the tab calls this once. */
export function checksTabHooks(): void {
  beforeAll(async () => {
    await loadNamespaces();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
}

/**
 * The order's Checks tab, as one role sees it. `noRecord` has the Orders API
 * answer 404 for the order while the tracker still knows it: the page has the
 * checks but not the order's own amount.
 */
export async function checksWith(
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
