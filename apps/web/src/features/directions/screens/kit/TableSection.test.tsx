import type { MaskedField, TrackerOrder } from "@orderpilot/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { server } from "@/test/server";
import { TableSection } from "./TableSection";

// The kit sheet's table reads the tracker list, which masks an order's value
// for the role asking (#291). These are the two answers it can get.
const SHOWN: MaskedField = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: false,
  value: "31406.97",
  reason: null,
};
const HIDDEN: MaskedField = {
  ...SHOWN,
  masked: true,
  value: null,
  reason: "price",
};

function row(amount: MaskedField): TrackerOrder {
  return {
    orderNo: "SO-0045",
    externalDocumentNo: "PO-0045",
    customerNo: "C-0001",
    customerName: "Synthetic customer",
    status: { code: "sample-short", label: "Packing list differs from the PO" },
    ownerRole: "SUPPORT",
    overdue: { overdue: false, daysOverdue: 0, reason: null },
    openExceptions: 0,
    shipmentDate: null,
    orderDate: "2026-10-01",
    amount,
    currencyCode: "USD",
  };
}

function serveRows(rows: readonly TrackerOrder[]) {
  server.use(
    http.get("*/api/v1/tracker/orders", () =>
      HttpResponse.json({
        data: rows,
        meta: { page: 1, pageSize: 40, total: rows.length, mock: true },
      }),
    ),
  );
}

function renderTable() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TableSection />
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await i18n.loadNamespaces([
    "directions-kit",
    "directions-orders",
    "directions-parts",
  ]);
});

describe("the kit sheet's tracker table", () => {
  it("shows an order's value to a role that may see it", async () => {
    serveRows([row(SHOWN)]);
    renderTable();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("USD 31,406.97")).toBeVisible();
  });

  it("draws the server's mask with its reason, and no figure, where the role's prices are hidden (#291)", async () => {
    serveRows([row(HIDDEN)]);
    renderTable();
    const table = await screen.findByRole("table");
    expect(
      within(table).getByRole("button", { name: /Hidden/ }),
    ).toHaveAccessibleDescription(
      "Hidden: prices are for roles that work with pricing",
    );
    expect(within(table).queryByText(/USD/)).toBeNull();
  });
});
