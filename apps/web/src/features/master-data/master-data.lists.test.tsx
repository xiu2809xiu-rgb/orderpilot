import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerRow, VendorRow } from "@orderpilot/shared";
import { toCsv } from "@/components/common/data-table/export/csv";
import i18n from "@/i18n";
import { getMasterDataFiltersMockHandler } from "@/lib/api/generated/endpoints/master-data/master-data.msw";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { itemColumns } from "./itemColumns";
import {
  filters,
  hidden,
  load,
  onAPhone,
  renderAt,
  row,
  shown,
} from "./masterDataTestKit";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

/** Presses every head that sorts, and says what the server was asked for each time. */
async function sortByEach(asked: URLSearchParams[]) {
  const user = userEvent.setup();
  const orders: string[] = [];
  for (const head of screen.getAllByTitle(/^Sort by /)) {
    const before = asked.length;
    await user.click(head);
    await waitFor(() => {
      expect(asked.length).toBeGreaterThan(before);
    });
    orders.push(order(asked.at(-1)));
  }
  return orders;
}

/** The lines of the CSV file that the list's More menu makes, and into `names` what it is called. */
async function csvOfTheList(names: string[] = []) {
  const user = userEvent.setup();
  const made = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
  // The page downloads through a link of its own, which jsdom would follow.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (this.download) names.push(this.download);
  });
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Export as CSV" }),
  );
  await waitFor(() => {
    expect(made).toHaveBeenCalledOnce();
  });
  const file = must(made.mock.calls[0])[0];
  expect(file).toBeInstanceOf(Blob);
  return (await (file as Blob).text()).split("\r\n");
}

describe("the export of a list", () => {
  it.each([
    ["customers", customer("C-0009", 2)],
    ["vendors", vendor("V-0002", 1)],
    ["items", row("I-0004", "short")],
  ])(
    "asks for all the %s that the filters show, 200 at a time",
    async (list, one) => {
      await load();
      const asked: string[] = [];
      server.use(
        getMasterDataFiltersMockHandler(filters),
        http.get(`*/api/v1/master-data/${list}`, ({ request }) => {
          const { page, pageSize, search } = Object.fromEntries(
            new URL(request.url).searchParams,
          );
          asked.push(
            `${String(search)}, ${String(page)} of ${String(pageSize)}`,
          );
          const full = page === "1" && pageSize === "200";
          return HttpResponse.json({
            data: Array.from({ length: full ? 200 : 1 }, () => one),
            meta: { page: 1, pageSize: 25, total: 201, mock: true },
          });
        }),
      );
      renderAt(`/master-data/${list}?search=syn`);
      await screen.findAllByText(one.no);
      const names: string[] = [];
      const lines = await csvOfTheList(names);
      expect(names).toEqual([`${list}.csv`]);
      expect(lines).toHaveLength(202);
      expect(asked.slice(-2)).toEqual(["syn, 1 of 200", "syn, 2 of 200"]);
    },
  );
});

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

  it("marks a late one in red, and sorts by what the server can sort", async () => {
    await load();
    const asked = answer("customers", [customer("C-0009", 2)]);
    renderAt("/master-data/customers");
    expect(await screen.findByText("2 late")).toHaveAttribute(
      "data-tone",
      "danger",
    );
    expect(await sortByEach(asked)).toEqual([
      "no asc",
      "name asc",
      "overdueOrders asc",
      "openOrders asc",
    ]);
  });

  it("exports every column that is on screen", async () => {
    await load();
    answer("customers", [customer("C-0009", 2), customer("C-0001", 0)]);
    renderAt("/master-data/customers");
    await screen.findByText("2 late");
    expect(await csvOfTheList()).toEqual([
      "No.,Name,Late,To ship,Country,Payment terms",
      "C-0009,Synthetic Traders C-0009,2,4,India,Prepaid",
      "C-0001,Synthetic Traders C-0001,0,4,India,Prepaid",
    ]);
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
      "Open POs",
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

  it("marks a late one in red, and sorts by what the server can sort", async () => {
    await load();
    const asked = answer("vendors", [vendor("V-0002", 1)]);
    renderAt("/master-data/vendors");
    expect(await screen.findByText("1 late")).toHaveAttribute(
      "data-tone",
      "danger",
    );
    expect(await sortByEach(asked)).toEqual([
      "no asc",
      "name asc",
      "overduePurchaseOrders asc",
      "openPurchaseOrders asc",
      "itemsSupplied asc",
      "balanceLcy asc",
    ]);
  });

  it("exports every column that is on screen", async () => {
    await load();
    answer("vendors", [vendor("V-0002", 1)]);
    renderAt("/master-data/vendors");
    await screen.findByText("1 late");
    expect(await csvOfTheList()).toEqual([
      "No.,Name,Late,Open POs,Items supplied,Payment terms,Balance",
      'V-0002,Synthetic Vendor V-0002,1,3,25,30 days,"USD 1,200.00"',
    ]);
  });

  it("says in the file too that a balance is hidden", async () => {
    await load();
    const balanceLcy = hidden("vendor.balanceLcy", "price");
    answer("vendors", [{ ...vendor("V-0002", 1), balanceLcy }]);
    renderAt("/master-data/vendors");
    await screen.findByText("1 late");
    expect(await csvOfTheList()).toEqual([
      "No.,Name,Late,Open POs,Items supplied,Payment terms,Balance",
      "V-0002,Synthetic Vendor V-0002,1,3,25,30 days,Hidden",
    ]);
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
      "Months of stock",
      "Part number",
      "Price",
    ]);
    // A long description is cut to fit, so the whole of it shows on hover.
    expect(screen.getByText("Synthetic switch I-0004")).toHaveAttribute(
      "title",
      "Synthetic switch I-0004",
    );
    expect(await sortByEach(asked)).toEqual([
      "no asc",
      "description asc",
      "availableStock asc",
      "monthsOfCover asc",
      "unitPrice asc",
    ]);
  });

  it("exports what is on screen, and the columns that Columns brings back too once they are", async () => {
    await load();
    answer("items", [row("I-0004", "short")]);
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0004");
    const heads =
      "No.,Description,Availability,Available,Months of stock,Part number,Price";
    const words =
      "I-0004,Synthetic switch I-0004,Short,46,1.2,PN-I-0004,USD 250.00";
    expect(await csvOfTheList()).toEqual([heads, words]);

    const columns = itemColumns(i18n.getFixedT("en", "master-data"), false);
    expect(toCsv(columns, [row("I-0004", "short")]).split("\r\n")).toEqual([
      `${heads},Vendor,Brand,Category,On hand,On sales orders,On purchase orders`,
      `${words},V-0001 Synthetic Vendor One,Synthetic Brand,Networking,120,80,6`,
    ]);
    const unitPrice = hidden("item.unitPrice", "price");
    expect(
      toCsv(columns, [{ ...row("I-0004", "short"), unitPrice }]),
    ).toContain(",PN-I-0004,Hidden,");
    // The ones that wait behind Columns, and which of all of them sort.
    const names = (keep: (column: (typeof columns)[number]) => unknown) =>
      columns.filter(keep).map((column) => column.id);
    expect(names((column) => column.defaultHidden)).toEqual([
      "vendor",
      "brand",
      "category",
      "inventory",
      "qtyOnSalesOrder",
      "qtyOnPurchOrder",
    ]);
    expect(names((column) => column.sortable)).toEqual([
      "no",
      "description",
      "availableStock",
      "monthsOfCover",
      "unitPrice",
      "brand",
      "inventory",
      "qtyOnSalesOrder",
      "qtyOnPurchOrder",
    ]);
  });

  /** An item with none on hand, so that all it has is on order. */
  const allOnOrder = (no: string, availability: "short" | "low" | "ok") => ({
    ...row(no, availability),
    inventory: "0",
    qtyOnPurchOrder: "126",
  });

  it("does not tick off an item with none on hand: the mark says that it is on order, in the file too", async () => {
    await load();
    answer("items", [
      allOnOrder("I-0004", "short"),
      allOnOrder("I-0005", "low"),
      allOnOrder("I-0006", "ok"),
      { ...allOnOrder("I-0007", "ok"), inventory: "1" },
    ]);
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0006");
    const at = heads().indexOf("Availability");
    const marks = screen
      .getAllByRole("row")
      .slice(1)
      .map((line) => must(within(line).getAllByRole("cell")[at]))
      .map(({ textContent, firstElementChild }) => [
        textContent,
        firstElementChild?.getAttribute("data-family"),
      ]);
    expect(marks).toEqual([
      ["Short", "blocked"],
      ["Low", "waiting"],
      ["On order", "neutral"],
      ["OK", "ready"],
    ]);
    const [, ...lines] = await csvOfTheList();
    expect(lines.map((line) => line.split(",")[at])).toEqual([
      "Short",
      "Low",
      "On order",
      "OK",
    ]);
  });

  it("says so on a phone too, in the row's first cell, and finds such an item under OK", async () => {
    onAPhone();
    await load();
    const user = userEvent.setup();
    const asked = answer("items", [allOnOrder("I-0006", "ok")]);
    renderAt("/master-data/items");
    const link = await screen.findByRole("link", { name: "I-0006" });
    const first = must(link.closest("td"));
    expect(within(first).getByText("On order")).toHaveAttribute(
      "data-family",
      "neutral",
    );
    await user.click(screen.getByRole("combobox", { name: "Availability" }));
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["Any availability", "Short", "Low", "OK"]);
    await user.click(screen.getByRole("option", { name: "OK" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("availability")).toBe("ok");
    });
  });

  it("says in a word why an item has no months of stock, in the file too", async () => {
    await load();
    answer("items", [
      ...(
        [
          ["I-0001", "unsold"],
          ["I-0002", "new"],
          ["I-0003", "unread"],
        ] as const
      ).map(([no, state]) => ({
        ...row(no, "ok"),
        cover: { state, monthsOfCover: null },
      })),
      { ...row("I-0005", "ok"), cover: { state: "out", monthsOfCover: "0.0" } },
    ]);
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0001");
    const at = heads().indexOf("Months of stock");
    // A figure stands to the right, as in every other column of numbers.
    expect(screen.getAllByRole("columnheader")[at]).toHaveClass("text-right");
    const words = screen
      .getAllByRole("row")
      .slice(1)
      .map((line) => within(line).getAllByRole("cell")[at]?.textContent);
    expect(words).toEqual(["No sales", "New", "Not known", "0.0"]);
    const [, ...lines] = await csvOfTheList();
    expect(lines.map((line) => line.split(",")[at])).toEqual([
      "No sales",
      "New",
      "Not known",
      "0",
    ]);
  });

  it("narrows by how long the stock lasts, behind More filters", async () => {
    await load();
    const user = userEvent.setup();
    const asked = answer("items", [row("I-0004", "short")]);
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0004");
    expect(
      screen.queryByRole("combobox", { name: "Months of stock" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More filters" }));
    const choice = await screen.findByRole("combobox", {
      name: "Months of stock",
    });
    await user.click(choice);
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual([
      "Any months of stock",
      "Less than 1 month",
      "1 to 3 months",
      "More than 3 months",
      "Not known",
    ]);
    await user.click(screen.getByRole("option", { name: "Not known" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("cover")).toBe("unknown");
    });
  });
});
