import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { LOW_STOCK_THRESHOLD } from "@orderpilot/shared";
import { runPrimaryAction } from "@/components/common";
import {
  getMasterDataCustomerMockHandler,
  getMasterDataCustomersMockHandler,
  getMasterDataFiltersMockHandler,
  getMasterDataItemMockHandler,
  getMasterDataItemsMockHandler,
  getMasterDataVendorMockHandler,
  getMasterDataVendorsMockHandler,
} from "@/lib/api/generated/endpoints/master-data/master-data.msw";
import locale from "@/locales/en/master-data.json";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  customerOrder,
  customerRecord,
  filters,
  hidden,
  itemList,
  itemRecord,
  load,
  onAPhone,
  purchaseLine,
  purchaseOrder,
  renderAt,
  row,
  shortItem,
  vendorRecord,
} from "./masterDataTestKit";

describe("a record's heading", () => {
  it("leads an item with its name, and puts its number in a badge that copies it", async () => {
    await load();
    server.use(getMasterDataItemMockHandler(shortItem));
    const user = userEvent.setup();
    renderAt("/master-data/items/I-0004");
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Synthetic switch I-0004");
    const copy = screen.getByRole("button", {
      name: "Copy item number I-0004",
    });
    expect(copy).toHaveTextContent("I-0004");
    await user.click(copy);
    expect(await navigator.clipboard.readText()).toBe("I-0004");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("does the same for a customer and a vendor", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    const first = renderAt("/master-data/customers/C-0003");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Synthetic Traders",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Copy customer number C-0003" }),
    ).toHaveTextContent("C-0003");
    first.unmount();

    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    renderAt("/master-data/vendors/V-0001");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Synthetic Vendor One",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Copy vendor number V-0001" }),
    ).toHaveTextContent("V-0001");
  });
});

describe.each([
  {
    what: "an item",
    list: "Items",
    path: "/master-data/items",
    no: "I-0004",
    name: "Synthetic switch I-0004",
    found: getMasterDataItemMockHandler(shortItem),
    title: "No such item",
    words: "Business Central has no item numbered I-9999.",
    missing: "I-9999",
  },
  {
    what: "a customer",
    list: "Customers",
    path: "/master-data/customers",
    no: "C-0003",
    name: "Synthetic Traders",
    found: getMasterDataCustomerMockHandler(customerRecord()),
    title: "No such customer",
    words: "Business Central has no customer numbered C-9999.",
    missing: "C-9999",
  },
  {
    what: "a vendor",
    list: "Vendors",
    path: "/master-data/vendors",
    no: "V-0001",
    name: "Synthetic Vendor One",
    found: getMasterDataVendorMockHandler(vendorRecord()),
    title: "No such vendor",
    words: "Business Central has no vendor numbered V-9999.",
    missing: "V-9999",
  },
])("the page of $what", ({ list, path, no, name, found, ...unknown }) => {
  const wayBack = () => screen.getByRole("link", { name: list });

  it("has the way back to its list above it", async () => {
    await load();
    server.use(found);
    renderAt(`${path}/${no}`);
    await screen.findByRole("heading", { level: 1, name });
    expect(wayBack()).toHaveAttribute("href", path);
  });

  it("names a number that Business Central does not know, and keeps the way back", async () => {
    await load();
    server.use(
      http.get(`*/api/v1${path}/:no`, () =>
        HttpResponse.json(errorBody("NOT_FOUND"), { status: 404 }),
      ),
    );
    renderAt(`${path}/${unknown.missing}`);
    expect(await screen.findByText(unknown.title)).toBeVisible();
    expect(screen.getByText(unknown.words)).toBeVisible();
    expect(wayBack()).toHaveAttribute("href", path);
  });
});

describe("stock words", () => {
  it("names the stock the same four ways, with Available last, on the item's page", async () => {
    await load();
    server.use(getMasterDataItemMockHandler(shortItem));
    renderAt("/master-data/items/I-0004");
    await screen.findByRole("heading", { level: 1 });
    const labels = screen
      .getAllByText(/^(On hand|On sales orders|On purchase orders|Available)$/)
      .slice(0, 4)
      // Without the sign of the sum, which only a sighted person needs.
      .map((element) => element.textContent.replace(/^[-+=]/, ""));
    expect(labels).toEqual([
      "On hand",
      "On sales orders",
      "On purchase orders",
      "Available",
    ]);
    expect(screen.queryByText(/Qty\. on/)).toBeNull();
    expect(screen.queryByText("Inventory")).toBeNull();
  });

  it("uses them in the list's columns, where the mark and its figure come before how long it lasts", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataItemsMockHandler(itemList([row("I-0004", "ok")])),
    );
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0004");
    const heads = screen
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    const at = heads.indexOf("Availability");
    expect(heads.slice(at, at + 3)).toEqual([
      "Availability",
      "Available",
      "Months of stock",
    ]);
    expect(heads).not.toContain("Stock");
  });

  it("holds the four words in the locale for the columns that start hidden too", () => {
    expect(locale.items.columns).toMatchObject({
      inventory: "On hand",
      qtyOnSalesOrder: "On sales orders",
      qtyOnPurchOrder: "On purchase orders",
      availableStock: "Available",
    });
  });
});

describe("the rule behind Short", () => {
  it("is one press from the mark, in the head of the list's Availability column", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataItemsMockHandler(itemList([row("I-0004", "short")])),
    );
    const user = userEvent.setup();
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0004");
    const head = screen.getByRole("columnheader", { name: /Availability/ });
    within(head)
      .getByRole("button", { name: "How Short and Low are decided" })
      .focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        /an open order needs more of this item than is Available/,
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        /and Business Central has no purchase order for the rest yet/,
      ),
    ).toBeVisible();
    // Read from the shared constant, so the sentence and the API's rule cannot
    // drift apart.
    expect(
      within(dialog).getByText(
        `Low: Available is under ${String(LOW_STOCK_THRESHOLD)}, and no open order is short.`,
      ),
    ).toBeVisible();
  });
});

describe("payment terms", () => {
  it("read as words on a customer's page, and a code that is not known stays as it is", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    const first = renderAt("/master-data/customers/C-0003");
    expect(await screen.findByText("30% deposit")).toBeInTheDocument();
    expect(screen.queryByText("30% DEPOSIT")).toBeNull();
    first.unmount();

    server.use(
      getMasterDataCustomerMockHandler(
        customerRecord({ paymentTermsCode: "NET 45 EOM" }),
      ),
    );
    renderAt("/master-data/customers/C-0003");
    expect(await screen.findByText("NET 45 EOM")).toBeInTheDocument();
  });

  it("read as words in the customers list", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataCustomersMockHandler({
        data: [
          {
            no: "C-0003",
            name: "Synthetic Traders",
            countryRegionCode: "IN",
            currencyCode: "USD",
            paymentTermsCode: "LC AT SIGHT",
            openOrders: 1,
            overdueOrders: 0,
          },
        ],
        meta: { page: 1, pageSize: 25, total: 1, mock: true },
      }),
    );
    renderAt("/master-data/customers");
    expect(await screen.findByText("Letter of credit at sight")).toBeVisible();
  });
});

describe("a column that is hidden for the role", () => {
  const vendorRow = (no: string) => ({
    no,
    name: `Synthetic Vendor ${no}`,
    currencyCode: "USD",
    paymentTermsCode: "30 DAYS",
    openPurchaseOrders: 1,
    overduePurchaseOrders: 0,
    itemsSupplied: 2,
    balanceLcy: hidden("vendor.balanceLcy", "role"),
  });

  it("says why once in the vendors list's header and leaves a dash in the cells", async () => {
    await load();
    const user = userEvent.setup();
    server.use(
      getMasterDataVendorsMockHandler({
        data: [vendorRow("V-0001"), vendorRow("V-0002")],
        meta: { page: 1, pageSize: 25, total: 2, mock: true },
      }),
    );
    const view = renderAt("/master-data/vendors", "WAREHOUSE");
    await screen.findByText("Synthetic Vendor V-0001");
    expect(screen.queryByRole("img", { name: "Hidden" })).toBeNull();
    const why = screen.getByRole("button", { name: "Why is Balance hidden?" });
    expect(screen.getAllByText("Hidden for your role")).toHaveLength(2);
    why.focus();
    await user.keyboard("{Enter}");
    expect(
      within(await screen.findByRole("dialog")).getByText(
        "Your role does not include this detail.",
      ),
    ).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("does the same for the price on the items list, with the server's reason", async () => {
    await load();
    const user = userEvent.setup();
    const masked = {
      ...row("I-0004", "ok"),
      unitPrice: hidden("item.unitPrice", "price"),
    };
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataItemsMockHandler(itemList([masked])),
    );
    renderAt("/master-data/items", "WAREHOUSE");
    await screen.findByText("Synthetic switch I-0004");
    expect(screen.queryByRole("img", { name: "Hidden" })).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Why is Price hidden?" }),
    );
    expect(
      within(await screen.findByRole("dialog")).getByText(
        "Prices are hidden unless your role works with pricing.",
      ),
    ).toBeVisible();
  });

  it("does the same for a vendor's purchase order totals", async () => {
    await load();
    const total = hidden("purchaseOrder.total", "price");
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          openPurchaseOrders: [
            purchaseOrder("PO-0001", { total }),
            purchaseOrder("PO-0002", { total }),
          ],
        }),
      ),
    );
    const why = { name: "Why is Total hidden?" };
    const view = renderAt("/master-data/vendors/V-0001", "WAREHOUSE");
    await screen.findByText("PO-0001");
    expect(screen.getByRole("button", why)).toBeVisible();
    expect(screen.getAllByText("Hidden for your role")).toHaveLength(2);
    view.unmount();

    // A phone leaves the column out, and says the same once under the rows.
    onAPhone();
    renderAt("/master-data/vendors/V-0001", "WAREHOUSE");
    await screen.findByText("PO-0001");
    expect(screen.queryByRole("columnheader", { name: /Total/ })).toBeNull();
    expect(screen.getByRole("button", why)).toBeVisible();
    expect(screen.queryByText("Hidden for your role")).toBeNull();
  });

  it("does the same for the unit costs of an item's purchase orders", async () => {
    await load();
    const unitCost = hidden("item.unitCost", "price");
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          purchaseLines: [
            purchaseLine({ unitCost }),
            purchaseLine({ purchaseOrderNo: "PO-0050", unitCost }),
          ],
        }),
      ),
    );
    renderAt("/master-data/items/I-0004", "SUPPORT");
    await screen.findByText("2 open purchase orders");
    const table = screen.getByRole("table", {
      name: "Open purchase orders for this item",
    });
    expect(
      within(table).getAllByRole("button", {
        name: "Why is Unit cost hidden?",
      }),
    ).toHaveLength(1);
    expect(within(table).getAllByText("Hidden for your role")).toHaveLength(2);
    expect(within(table).queryByRole("img", { name: "Hidden" })).toBeNull();
  });

  it("does the same for the values of a customer's orders", async () => {
    await load();
    const amount = hidden("order.amount", "price");
    server.use(
      getMasterDataCustomerMockHandler(
        customerRecord({
          orders: [
            customerOrder("SO-0031", { amount }),
            customerOrder("SO-0032", { amount }),
          ],
        }),
      ),
    );
    renderAt("/master-data/customers/C-0003", "WAREHOUSE");
    await screen.findByRole("link", { name: "SO-0031" });
    expect(
      screen.getByRole("button", { name: "Why is Value hidden?" }),
    ).toBeVisible();
    expect(screen.getAllByText("Hidden for your role")).toHaveLength(2);
  });

  it("leaves a column alone when the role can read it", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataItemsMockHandler(itemList([row("I-0004", "ok")])),
    );
    renderAt("/master-data/items");
    await screen.findByText("Synthetic switch I-0004");
    expect(
      screen.queryByRole("button", { name: /Why is Price hidden/ }),
    ).toBeNull();
    expect(screen.getByText("USD 250.00")).toBeVisible();
  });
});

describe("a customer's orders", () => {
  const table = () =>
    screen.findByRole("table", {
      name: "Open orders of this customer",
    });

  it("stand in one list, the late one with what is late, each linked to its own page", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    const view = renderAt("/master-data/customers/C-0003");
    const [, late, next] = within(await table()).getAllByRole("row");
    expect(must(late)).toHaveTextContent(
      /SO-0024.*11 days late Bill of lading/,
    );
    expect(must(next)).toHaveTextContent(/SO-0031.*Packing/);
    expect(must(next)).not.toHaveTextContent("late");
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "SO-0031" })).toHaveAttribute(
      "href",
      "/orders/SO-0031",
    );
    expect(
      screen.getByRole("link", { name: "See all in Orders" }),
    ).toHaveAttribute("href", "/orders?customer=C-0003");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("have no currency column: every price is in USD and says so", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt("/master-data/customers/C-0003");
    const heads = within(await table())
      .getAllByRole("columnheader")
      .map((head) => head.textContent);
    expect(heads).toEqual([
      "Order",
      "Customer PO",
      "Status",
      "Ship date",
      "Value",
    ]);
    expect(screen.getAllByText("USD 5,000.00")).toHaveLength(2);
  });

  it("say so when there are none, and the way to all of them stays", async () => {
    await load();
    server.use(
      getMasterDataCustomerMockHandler(customerRecord({ orders: [] })),
    );
    renderAt("/master-data/customers/C-0003");
    expect(
      await screen.findByText("This customer has no open orders."),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 2, name: "Nothing to ship" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "See all in Orders" }),
    ).toBeVisible();
  });

  it("start from the customer: New order opens the form for it, by its number", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt("/master-data/customers/C-0003");
    expect(
      await screen.findByRole("link", { name: /^New order/ }),
    ).toHaveAttribute("href", "/orders/new?customer=C-0003");
  });

  it("start by the key N too, which the shell hands to the page's one action", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt("/master-data/customers/C-0003");
    await table();
    await waitFor(() => {
      expect(runPrimaryAction()).toBe(true);
    });
    expect(
      await screen.findByText("Order form at /orders/new?customer=C-0003"),
    ).toBeVisible();
  });

  it("offer no New order to a role that may not start one", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt("/master-data/customers/C-0003", "WAREHOUSE");
    await table();
    expect(screen.queryByRole("link", { name: /New order/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /New order/ })).toBeNull();
    expect(runPrimaryAction()).toBe(false);
  });

  it("open from an item's page on the order's own page too", async () => {
    await load();
    server.use(getMasterDataItemMockHandler(shortItem));
    renderAt("/master-data/items/I-0004");
    expect(
      await screen.findByRole("link", { name: "SO-0012" }),
    ).toHaveAttribute("href", "/orders/SO-0012");
    expect(
      screen.getByRole("link", { name: "Synthetic Traders" }),
    ).toHaveAttribute("href", "/master-data/customers/C-0003");
  });
});
