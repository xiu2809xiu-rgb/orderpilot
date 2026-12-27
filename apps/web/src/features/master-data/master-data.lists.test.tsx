import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerRow, VendorRow } from "@orderpilot/shared";
import { getMasterDataFiltersMockHandler } from "@/lib/api/generated/endpoints/master-data/master-data.msw";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  filters,
  load,
  onAPhone,
  renderAt,
  row,
  shown,
} from "./masterDataTestKit";

afterEach(() => {
  vi.unstubAllGlobals();
});

const customer = (no: string, overdueOrders: number): CustomerRow => ({
  no,
  name: `Synthetic Traders ${no}`,
  countryRegionCode: "IN",
  currencyCode: "USD",
  paymentTermsCode: "PREPAID",
  openOrders: 4,
  overdueOrders,
});
const vendor = (no: string, overduePurchaseOrders: number): VendorRow => ({
  no,
  name: `Synthetic Vendor ${no}`,
  currencyCode: "USD",
  paymentTermsCode: "30 DAYS",
  openPurchaseOrders: 3,
  overduePurchaseOrders,
  itemsSupplied: 25,
  balanceLcy: shown("vendor.balanceLcy", "1200.00"),
});

/** Answers one list with these rows, and keeps the question of each request. */
function answer(list: "customers" | "vendors" | "items", data: unknown[]) {
  const asked: URLSearchParams[] = [];
  server.use(
    getMasterDataFiltersMockHandler(filters),
    http.get(`*/api/v1/master-data/${list}`, ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json({
        data,
        meta: { page: 1, pageSize: 25, total: data.length, mock: true },
      });
    }),
  );
  return asked;
}

/** The columns by their names, without the last one, which holds the row's menu. */
const heads = () => {
  const names = screen
    .getAllByRole("columnheader")
    .map((head) => head.textContent);
  expect(names.at(-1)).toBe("Row actions");
  return names.slice(0, -1);
};
const order = (query: URLSearchParams | undefined) =>
  `${String(query?.get("sort"))} ${String(query?.get("direction"))}`;

describe("the customers list", () => {
  it("asks for the late ones first, and marks only them", async () => {
    await load();
    const asked = answer("customers", [
      customer("C-0009", 2),
      customer("C-0001", 0),
    ]);
    const view = renderAt("/master-data/customers");
    const late = (await screen.findByText("2 late")).closest("tr");
    expect(must(late)).toHaveTextContent("Synthetic Traders C-0009");
    expect(order(asked[0])).toBe("overdueOrders desc");
    // The other one says nothing: no 0 to read past.
    const cells = within(
      must(screen.getByText("Synthetic Traders C-0001").closest("tr")),
    ).getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent).slice(0, 4)).toEqual([
      "C-0001",
      "Synthetic Traders C-0001",
      "",
      "4",
    ]);
    expect(heads()).toEqual([
      "No.",
      "Name",
      "Late",
      "To ship",
      "Country",
      "Payment terms",
    ]);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("follows the viewer as soon as they sort it, and comes back when they stop", async () => {
    const user = userEvent.setup();
    await load();
    const asked = answer("customers", [customer("C-0001", 0)]);
    renderAt("/master-data/customers");
    const name = () => screen.getByRole("button", { name: /^Name/ });
    await screen.findByText("Synthetic Traders C-0001");
    for (const expected of ["name asc", "name desc", "overdueOrders desc"]) {
      await user.click(name());
      await waitFor(() => {
        expect(order(asked.at(-1))).toBe(expected);
      });
    }
  });

  it("shows on a phone that a customer is late, in the row's first cell", async () => {
    onAPhone();
    await load();
    answer("customers", [customer("C-0009", 1)]);
    renderAt("/master-data/customers");
    const link = await screen.findByRole("link", { name: "C-0009" });
    const first = must(link.closest("td"));
    expect(within(first).getByText("Synthetic Traders C-0009")).toBeVisible();
    expect(within(first).getByText("1 late")).toBeVisible();
  });
});

describe("the vendors list", () => {
  it("asks for the vendors with a late delivery first, and has no currency column", async () => {
    await load();
    const asked = answer("vendors", [vendor("V-0002", 1), vendor("V-0001", 0)]);
    const view = renderAt("/master-data/vendors");
    const late = (await screen.findByText("1 late")).closest("tr");
    expect(must(late)).toHaveTextContent("Synthetic Vendor V-0002");
    expect(screen.getAllByText(/late$/)).toHaveLength(1);
    expect(order(asked[0])).toBe("overduePurchaseOrders desc");
    expect(heads()).toEqual([
      "No.",
      "Name",
      "Late",
      "Open purchase orders",
      "Items supplied",
      "Payment terms",
      "Balance",
    ]);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("can be sorted by late by hand too", async () => {
    await load();
    const asked = answer("vendors", [vendor("V-0002", 1)]);
    renderAt("/master-data/vendors?sort=overduePurchaseOrders&direction=asc");
    await screen.findByText("Synthetic Vendor V-0002");
    expect(order(asked[0])).toBe("overduePurchaseOrders asc");
  });
});

describe("the items list", () => {
  it("asks for the short ones first, and has the mark right after the name", async () => {
    await load();
    const asked = answer("items", [
      row("I-0004", "short"),
      row("I-0001", "ok"),
    ]);
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0004");
    expect(order(asked[0])).toBe("availability asc");
    expect(heads()).toEqual([
      "No.",
      "Description",
      "Availability",
      "Available",
      "On hand",
      "Part number",
      "Price",
      "Vendor",
    ]);
  });
});
