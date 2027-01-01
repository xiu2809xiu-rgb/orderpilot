// What the lists and the folded facts of a record's page say, cell by cell. A
// test that looks for one or two words does not see a column that went missing.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ItemDetail, VendorDetail } from "@orderpilot/shared";
import {
  getMasterDataCustomerMockHandler,
  getMasterDataItemMockHandler,
  getMasterDataVendorMockHandler,
} from "@/lib/api/generated/endpoints/master-data/master-data.msw";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  customerOrder,
  customerRecord,
  hidden,
  itemRecord,
  load,
  onAPhone,
  purchaseLine,
  purchaseOrder,
  renderAt,
  shortItem,
  shown,
  vendorRecord,
} from "./masterDataTestKit";

beforeAll(load);
afterEach(() => {
  vi.unstubAllGlobals();
});

const CUSTOMER = "/master-data/customers/C-0003";
const ITEM = "/master-data/items/I-0004";
const VENDOR = "/master-data/vendors/V-0001";

/** The words of every cell of a table, a line at a time, its heads first. A folded table is read too. */
async function cellsOf(caption: string): Promise<(string | null)[][]> {
  const table = await screen.findByRole("table", {
    name: caption,
    hidden: true,
  });
  return within(table)
    .getAllByRole("row", { hidden: true })
    .map((line) => [...line.children].map((cell) => cell.textContent));
}

/** The facts behind a folded line, each label with its value, in their order. */
async function factsBehind(line: string): Promise<(string | null)[][]> {
  const fold = must((await screen.findByText(line)).closest("details"));
  return [...fold.querySelectorAll("dt")].map((label) => [
    label.textContent,
    must(label.nextElementSibling).textContent,
  ]);
}

const toneOf = (words: string) =>
  screen.getByText(words).getAttribute("data-tone");

describe("the orders of a customer, cell by cell", () => {
  const CAPTION = "Open orders of this customer";

  it("have five columns on a laptop, and an order with no ship date an empty one", async () => {
    server.use(
      getMasterDataCustomerMockHandler(
        customerRecord({
          orders: [
            ...customerRecord().data.orders,
            customerOrder("SO-0040", { shipmentDate: null }),
          ],
        }),
      ),
    );
    renderAt(CUSTOMER);
    expect(await cellsOf(CAPTION)).toEqual([
      ["Order", "Customer PO", "Status", "Ship date", "Value"],
      [
        "SO-0024",
        "CPO-SO-0024",
        "11 days late Bill of lading",
        "30 Nov 2026",
        "USD 5,000.00",
      ],
      ["SO-0031", "CPO-SO-0031", "Packing", "30 Nov 2026", "USD 5,000.00"],
      ["SO-0040", "CPO-SO-0040", "Packing", "", "USD 5,000.00"],
    ]);
    expect(toneOf("11 days late")).toBe("danger");
  });

  it("have two on a phone, with the status under the order", async () => {
    onAPhone();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt(CUSTOMER);
    expect(await cellsOf(CAPTION)).toEqual([
      ["Order", "Value"],
      ["SO-002411 days late Bill of lading", "USD 5,000.00"],
      ["SO-0031Packing", "USD 5,000.00"],
    ]);
  });
});

describe("the orders that need an item, cell by cell", () => {
  const CAPTION = "Open orders that need this item";
  const [waiting, fine] = shortItem.data.orderLines;
  const lines: ItemDetail["orderLines"] = [
    { ...must(waiting), shipmentDate: "2026-11-30" },
    must(fine),
  ];

  it("have five columns on a laptop, and what is short is red", async () => {
    server.use(getMasterDataItemMockHandler(itemRecord({ orderLines: lines })));
    renderAt(ITEM);
    expect(await cellsOf(CAPTION)).toEqual([
      ["Order", "Customer", "Status", "Ship date", "To ship"],
      ["SO-0012", "Synthetic Traders", "Short by 100 ", "30 Nov 2026", "146"],
      ["SO-0013", "Synthetic Systems", "Packing", "", "30"],
    ]);
    // The heading says it in red too: this is the mark in the list.
    const list = screen.getByRole("table", { name: CAPTION });
    expect(within(list).getByText("Short by 100")).toHaveAttribute(
      "data-tone",
      "danger",
    );
  });

  it("have two on a phone, with the status under the order", async () => {
    onAPhone();
    server.use(getMasterDataItemMockHandler(itemRecord({ orderLines: lines })));
    renderAt(ITEM);
    expect(await cellsOf(CAPTION)).toEqual([
      ["Order", "To ship"],
      ["SO-0012Short by 100 ", "146"],
      ["SO-0013Packing", "30"],
    ]);
  });
});

describe("what is on order for an item, cell by cell", () => {
  const ORDERS = "Open purchase orders for this item";
  const SPRS = "SPRs for this item";
  const spr = (
    recordNo: string,
    patch: Partial<ItemDetail["sprs"][number]>,
  ): ItemDetail["sprs"][number] => ({
    recordNo,
    navisionNo: null,
    purchaseOrderStatus: null,
    orderNo: "SO-0012",
    state: "suggested",
    quantity: "100",
    needBy: "2026-11-05",
    requestedBy: "Synthetic Manager",
    ...patch,
  });
  const onItsWay = () =>
    itemRecord({
      purchaseLines: [
        purchaseLine({ daysOverdue: 5, sprRecordNo: "SPR-0009" }),
        purchaseLine({ purchaseOrderNo: "PO-0050" }),
      ],
      sprs: [
        spr("SPR-0010", { requestedBy: null }),
        spr("SPR-0011", { state: "with-approvers" }),
        spr("SPR-0012", {
          state: "ordered",
          navisionNo: "PO-0033",
          purchaseOrderStatus: "open",
        }),
        spr("SPR-0013", {
          state: "ordered",
          navisionNo: "PO-0034",
          purchaseOrderStatus: "received",
        }),
        spr("SPR-0014", { state: "approved" }),
        spr("SPR-0015", { state: "rejected" }),
      ],
    });

  it("its purchase orders have six columns once one came from an SPR", async () => {
    server.use(getMasterDataItemMockHandler(onItsWay()));
    renderAt(ITEM);
    expect(await cellsOf(ORDERS)).toEqual([
      ["No.", "SPR", "Expected", "Order date", "To arrive", "Unit cost"],
      [
        "PO-0041",
        "SPR-0009",
        "5 days late 24 Nov 2026",
        "20 Oct 2026",
        "300",
        "USD 12.00",
      ],
      ["PO-0050", "", "24 Nov 2026", "20 Oct 2026", "300", "USD 12.00"],
    ]);
  });

  it("its SPRs have seven, and each mark its own colour", async () => {
    server.use(getMasterDataItemMockHandler(onItsWay()));
    renderAt(ITEM);
    const rest = ["SO-0012", "Synthetic Manager", "5 Nov 2026"];
    expect(await cellsOf(SPRS)).toEqual([
      [
        "SPR",
        "Status",
        "Order",
        "Requested by",
        "Needed by",
        "Purchase order",
        "Quantity",
      ],
      ["SPR-0010", "Suggested", "SO-0012", "", "5 Nov 2026", "", "100"],
      ["SPR-0011", "Waiting for approval", ...rest, "", "100"],
      ["SPR-0012", "Ordered", ...rest, "PO-0033 On order", "100"],
      ["SPR-0013", "Ordered", ...rest, "PO-0034 Received", "100"],
      ["SPR-0014", "Approved", ...rest, "", "100"],
      ["SPR-0015", "Rejected", ...rest, "", "100"],
    ]);
    const familyOf = (words: string) =>
      screen
        .getAllByText(words)
        .map((mark) => mark.getAttribute("data-family"));
    expect(familyOf("Suggested")).toEqual(["draft"]);
    expect(familyOf("Waiting for approval")).toEqual(["waiting"]);
    expect(familyOf("Rejected")).toEqual(["blocked"]);
    expect(familyOf("Approved")).toEqual(["ready"]);
    expect(familyOf("Ordered")).toEqual(["done", "done"]);
    expect(toneOf("On order")).toBe("info");
    expect(toneOf("Received")).toBe("success");
  });

  it.each([
    ["SUPPORT", ["/sprs/SPR-0010"]],
    ["WAREHOUSE", []],
  ] as const)("an SPR's number leads %s to: %j", async (role, addresses) => {
    server.use(
      getMasterDataItemMockHandler(itemRecord({ sprs: [spr("SPR-0010", {})] })),
    );
    renderAt(ITEM, role);
    await screen.findByText("SPR-0010");
    expect(
      screen
        .queryAllByRole("link", { name: "SPR-0010", hidden: true })
        .map((link) => link.getAttribute("href")),
    ).toEqual(addresses);
  });

  const draft = () =>
    spr("SPR-0016", {
      state: "draft",
      orderNo: null,
      needBy: null,
      requestedBy: null,
    });

  it("the draft of an SPR says that it is one, and leads nowhere yet", async () => {
    server.use(getMasterDataItemMockHandler(itemRecord({ sprs: [draft()] })));
    renderAt(ITEM, "PRODUCT_MANAGER");
    expect((await cellsOf(SPRS)).slice(1)).toEqual([
      ["SPR-0016", "Draft", "", "", "", "", "100"],
    ]);
    expect(
      screen.queryByRole("link", { name: "SPR-0016", hidden: true }),
    ).toBeNull();
  });

  it("the draft of an SPR has nothing to say on a phone but what it is for and how many", async () => {
    onAPhone();
    server.use(getMasterDataItemMockHandler(itemRecord({ sprs: [draft()] })));
    renderAt(ITEM);
    expect((await cellsOf(SPRS)).slice(1)).toEqual([["SPR-0016Draft", "100"]]);
  });

  it("both have two columns on a phone", async () => {
    onAPhone();
    server.use(getMasterDataItemMockHandler(onItsWay()));
    renderAt(ITEM);
    const heads = async (caption: string) => (await cellsOf(caption))[0];
    expect(await heads(ORDERS)).toEqual(["No.", "Expected"]);
    expect(await heads(SPRS)).toEqual(["SPR", "Quantity"]);
  });

  it("an SPR's line on a phone ends with the purchase order's number when nobody says how that stands", async () => {
    onAPhone();
    const placed = spr("SPR-0014", {
      state: "ordered",
      navisionNo: "PO-0035",
    });
    server.use(getMasterDataItemMockHandler(itemRecord({ sprs: [placed] })));
    renderAt(ITEM);
    expect(await screen.findByText(/^for SO-0012/)).toHaveTextContent(
      /, needed by 5 Nov 2026, PO-0035$/,
    );
  });
});

describe("the lists of a vendor, cell by cell", () => {
  const ORDERS = "Open purchase orders for this vendor";
  const ITEMS = "Items this vendor supplies";
  const supplied: VendorDetail["items"] = (["short", "ok"] as const).map(
    (availability, at) => ({
      no: `I-000${String(at + 1)}`,
      description: `Synthetic switch ${String(at + 1)}`,
      vendorItemNo: `VN-${String(at + 1)}`,
      availableStock: "1400",
      availability,
    }),
  );

  it("its purchase orders have six columns once one came from an SPR", async () => {
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          openPurchaseOrders: [
            purchaseOrder("PO-0049", { daysOverdue: 1 }),
            purchaseOrder("PO-0072", { sprRecordNo: "SPR-0009" }),
          ],
        }),
      ),
    );
    renderAt(VENDOR);
    expect(await cellsOf(ORDERS)).toEqual([
      ["No.", "SPR", "Expected", "Order date", "To arrive", "Total"],
      [
        "PO-0049",
        "",
        "1 day late 20 Nov 2026",
        "2 Nov 2026",
        "120",
        "USD 2,400.00",
      ],
      [
        "PO-0072",
        "SPR-0009",
        "20 Nov 2026",
        "2 Nov 2026",
        "120",
        "USD 2,400.00",
      ],
    ]);
    expect(toneOf("1 day late")).toBe("danger");
  });

  it("its items have four, each number leads to the item, and the head says what Short is", async () => {
    server.use(
      getMasterDataVendorMockHandler(vendorRecord({ items: supplied })),
    );
    renderAt(VENDOR);
    expect(await cellsOf(ITEMS)).toEqual([
      ["No.", "Description", "Vendor item No.", "Available"],
      ["I-0001", "Synthetic switch 1", "VN-1", "Short1,400"],
      ["I-0002", "Synthetic switch 2", "VN-2", "1,400"],
    ]);
    const table = screen.getByRole("table", { name: ITEMS, hidden: true });
    expect(
      within(table).getByRole("link", { name: "I-0002", hidden: true }),
    ).toHaveAttribute("href", "/master-data/items/I-0002");
    const head = must(within(table).getByText("Available").closest("th"));
    expect(
      within(head).getByRole("button", {
        name: "How Short and Low are decided",
        hidden: true,
      }),
    ).toBeInTheDocument();
  });

  it("its items have two on a phone, with the description under the number", async () => {
    onAPhone();
    server.use(
      getMasterDataVendorMockHandler(vendorRecord({ items: supplied })),
    );
    renderAt(VENDOR);
    expect(await cellsOf(ITEMS)).toEqual([
      ["No.", "Available"],
      ["I-0001Synthetic switch 1", "Short1,400"],
      ["I-0002Synthetic switch 2", "1,400"],
    ]);
  });

  it("names only the problems its items have", async () => {
    const one = (availability: "short" | "low") => ({
      ...must(supplied[0]),
      availability,
    });
    for (const [items, line] of [
      [[one("short")], "1 item supplied: 1 short"],
      [[one("low"), one("low")], "2 items supplied: 2 low"],
    ] as const) {
      server.use(
        getMasterDataVendorMockHandler(vendorRecord({ items: [...items] })),
      );
      renderAt(VENDOR);
      expect(await screen.findByText(line)).toBeVisible();
      cleanup();
    }
  });

  it("says that a vendor supplies nothing, and offers no way to the items it has not", async () => {
    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    renderAt(VENDOR);
    expect(await screen.findByText("0 items supplied")).toBeVisible();
    expect(
      screen.getByText("This vendor supplies no items."),
    ).toBeInTheDocument();
    expect(screen.queryByText("See them in Items")).toBeNull();
  });
});

describe("the folded facts, each label with its value", () => {
  it("of a customer", async () => {
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt(CUSTOMER);
    expect(await factsBehind("Address, tax number and terms")).toEqual([
      [
        "Address",
        "12 Synthetic Road, Unit 3A, Mumbai, Maharashtra, 400001, India",
      ],
      ["Tax registration no.", "INZZ00000000001"],
      ["Payment terms", "30% deposit"],
      ["Currency", "USD"],
    ]);
  });

  it("of an item", async () => {
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({ unitCost: shown("item.unitCost", "180.00") }),
      ),
    );
    renderAt(ITEM);
    expect(await factsBehind("Price and details")).toEqual([
      ["Price", "USD 250.00"],
      ["Cost", "USD 180.00"],
      ["Vendor", "Synthetic Vendor One"],
      ["Vendor item No.", "VN-77"],
      ["Brand", "Synthetic Brand"],
      ["Category", "Networking"],
      ["Unit of measure", "PCS"],
    ]);
  });

  it("of a vendor", async () => {
    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    renderAt(VENDOR);
    expect(await factsBehind("Terms and currency")).toEqual([
      ["Payment terms", "30 days"],
      ["Currency", "USD"],
    ]);
  });
});

describe("a vendor's bank account, field by field", () => {
  const account = {
    code: "MAIN",
    bankName: shown("vendor.bankName", "Example Test Bank"),
    bankAccountNo: shown("vendor.bankAccountNo", "000-TEST-MAIN"),
    swiftCode: shown("vendor.swiftCode", "TESTSGS0"),
    iban: shown("vendor.iban", "XX00TEST0000000001"),
  };

  it("shows Finance all five", async () => {
    server.use(
      getMasterDataVendorMockHandler(vendorRecord({ bankAccounts: [account] })),
    );
    renderAt(VENDOR, "FINANCE");
    expect(await factsBehind("Bank account")).toEqual([
      ["Bank", "Example Test Bank"],
      ["Account No.", "000-TEST-MAIN"],
      ["SWIFT", "TESTSGS0"],
      ["IBAN", "XX00TEST0000000001"],
      ["Code", "MAIN"],
    ]);
  });

  it.each(["bankName", "bankAccountNo", "swiftCode", "iban"] as const)(
    "shows nothing of the account once the server hides its %s",
    async (field) => {
      server.use(
        getMasterDataVendorMockHandler(
          vendorRecord({
            bankAccounts: [
              { ...account, [field]: hidden(`vendor.${field}`, "bankDetails") },
            ],
          }),
        ),
      );
      renderAt(VENDOR, "WAREHOUSE");
      expect(await factsBehind("Bank account")).toEqual([]);
      expect(
        screen.getByText(
          "Bank details are hidden unless your role handles payments.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/TEST|Example/)).toBeNull();
    },
  );
});
