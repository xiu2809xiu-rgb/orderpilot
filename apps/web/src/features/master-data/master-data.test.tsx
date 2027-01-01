import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import {
  getMasterDataCustomerMockHandler,
  getMasterDataFiltersMockHandler,
  getMasterDataItemMockHandler,
  getMasterDataItemsMockHandler,
  getMasterDataVendorMockHandler,
} from "@/lib/api/generated/endpoints/master-data/master-data.msw";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  coverOf,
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
  shown,
  vendorRecord,
} from "./masterDataTestKit";

describe("the items list", () => {
  it("lists items with the Mock Business Central badge, marks the short one and links each record", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataItemsMockHandler(
        itemList([row("I-0004", "short"), row("I-0005", "ok")]),
      ),
    );
    const view = renderAt("/master-data/items");
    expect(await screen.findByText("Synthetic switch I-0004")).toBeVisible();
    expect(screen.getByText("Mock Business Central")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "I-0004" })).toHaveAttribute(
      "href",
      "/master-data/items/I-0004",
    );
    expect(screen.getAllByText("Short").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^New/ })).toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("sends the filter in the link to the server", async () => {
    await load();
    const seen: string[] = [];
    server.use(
      getMasterDataFiltersMockHandler(filters),
      http.get("*/api/v1/master-data/items", ({ request }) => {
        seen.push(new URL(request.url).search);
        return HttpResponse.json(itemList([row("I-0004", "short")]));
      }),
    );
    renderAt("/master-data/items?availability=short");
    await screen.findByText("Synthetic switch I-0004");
    expect(seen[0]).toContain("availability=short");
  });

  it("asks for the short ones first instead of a price sort, once the prices are masked for the role", async () => {
    await load();
    const seen: string[] = [];
    const masked = {
      ...row("I-0004", "short"),
      unitPrice: {
        ...shown("item.unitPrice", ""),
        masked: true,
        value: "",
      },
    };
    server.use(
      getMasterDataFiltersMockHandler(filters),
      http.get("*/api/v1/master-data/items", ({ request }) => {
        seen.push(new URL(request.url).search);
        return HttpResponse.json(itemList([masked]));
      }),
    );
    renderAt("/master-data/items?sort=unitPrice&direction=desc");
    await screen.findByText("Synthetic switch I-0004");
    await waitFor(() => {
      expect(seen.at(-1)).toContain("sort=availability&direction=asc");
    });
  });

  it("shows the error with its trace id and a retry", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      http.get("*/api/v1/master-data/items", () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-items-1"), {
          status: 500,
        }),
      ),
    );
    renderAt("/master-data/items");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("trace-items-1")).toBeInTheDocument();
    expect(
      within(alert).getByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });

  it("names the next step when there are no items", async () => {
    await load();
    server.use(
      getMasterDataFiltersMockHandler(filters),
      getMasterDataItemsMockHandler(itemList([])),
    );
    renderAt("/master-data/items");
    expect(await screen.findByText("No items yet")).toBeVisible();
  });
});

describe("an item", () => {
  it("leads with how long the stock lasts, says by its name that it is short, and lists the orders that need it", async () => {
    await load();
    server.use(getMasterDataItemMockHandler(shortItem));
    const view = renderAt("/master-data/items/I-0004");
    expect(
      await screen.findByRole("heading", { name: "Synthetic switch I-0004" }),
    ).toBeVisible();
    expect(screen.getByText("Part number PN-I-0004")).toBeVisible();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Stock lasts 0.7 months, until 23 Nov 2026",
      }),
    ).toHaveAttribute("data-tone", "calm");
    expect(
      screen.getByText(
        "70 on hand, all needed by open orders. 300 sold in the last three full months. 6 on order, not counted.",
      ),
    ).toBeVisible();
    expect(screen.getByText("Short: 46 available")).toHaveAttribute(
      "data-family",
      "blocked",
    );
    const list = screen.getByRole("table", {
      name: "Open orders that need this item",
    });
    const [, short, fine] = within(list).getAllByRole("row");
    expect(must(short)).toHaveTextContent("SO-0012");
    expect(must(short)).toHaveTextContent("Short by 100");
    expect(must(fine)).toHaveTextContent("Packing");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("folds away how the stock adds up, and one press opens it", async () => {
    const user = userEvent.setup();
    await load();
    server.use(getMasterDataItemMockHandler(shortItem));
    renderAt("/master-data/items/I-0004");
    const line = await screen.findByText("How Available adds up");
    expect(screen.getByText("On sales orders")).not.toBeVisible();
    await user.click(line);
    expect(screen.getByText("On sales orders")).toBeVisible();
    const sum = screen
      .getAllByRole("term")
      .map((term) => [
        term.textContent,
        must(term.nextElementSibling).textContent,
      ]);
    expect(sum.slice(1, 5)).toEqual([
      ["On hand", "70"],
      ["-On sales orders", "30"],
      ["+On purchase orders", "6"],
      ["=Available", "46"],
    ]);
    expect(
      screen.getByText(
        "Orders that no purchase order covers yet ask for 146 more. That is not in On sales orders.",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(/Business Central has no purchase order for the rest/),
    ).toBeVisible();
  });

  it("says the orders that wait are in the figure when the source counts them", async () => {
    await load();
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          qtyOnSalesOrder: "176",
          salesOrderBreakdown: {
            listed: "30",
            heldOut: "146",
            heldOutCounted: true,
          },
        }),
      ),
    );
    renderAt("/master-data/items/I-0004");
    expect(
      await screen.findByText(
        "On sales orders counts 146 for orders that no purchase order covers yet.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ask for 146 more/)).toBeNull();
  });

  it("says nothing of orders that wait when none does, and gives no rule for an item that is fine", async () => {
    await load();
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          availability: "ok",
          orderLines: [must(shortItem.data.orderLines[1])],
          salesOrderBreakdown: {
            listed: "30",
            heldOut: "0.00",
            heldOutCounted: true,
          },
        }),
      ),
    );
    renderAt("/master-data/items/I-0004");
    expect(await screen.findByText("46 available")).toHaveAttribute(
      "data-family",
      "ready",
    );
    expect(screen.queryByText(/no purchase order covers yet/)).toBeNull();
    expect(screen.queryByText(/no purchase order for the rest/)).toBeNull();
    expect(screen.queryByText(/Available is under/)).toBeNull();
  });

  it("gives the rule for an item that is low", async () => {
    await load();
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({ availability: "low", availableStock: "14" }),
      ),
    );
    renderAt("/master-data/items/I-0004");
    expect(await screen.findByText("Low: 14 available")).toHaveAttribute(
      "data-family",
      "waiting",
    );
    expect(
      screen.getByText(
        "Low: Available is under 25, and no open order is short.",
      ),
    ).toBeInTheDocument();
  });

  it("says in amber that none is left, and in ink why nobody can say how long it lasts", async () => {
    await load();
    for (const [cover, sentence, tone] of [
      [
        coverOf({ state: "out", monthsOfCover: "0.0", runsOutOn: null }),
        "No stock left",
        "low",
      ],
      [
        coverOf({ state: "unread", monthsOfCover: null, sold3m: null }),
        "Not known how long stock lasts",
        "calm",
      ],
    ] as const) {
      server.use(getMasterDataItemMockHandler(itemRecord({ cover })));
      const view = renderAt("/master-data/items/I-0004");
      expect(
        await screen.findByRole("heading", { level: 2, name: sentence }),
      ).toHaveAttribute("data-tone", tone);
      expect(await axeViolations(view.container)).toEqual([]);
      view.unmount();
    }
  });

  it("says of an empty shelf that what is available is all on order, and ticks nothing off", async () => {
    await load();
    for (const [availability, words, family] of [
      ["ok", "247 available, all on order", "neutral"],
      ["low", "Low: 247 available, all on order", "waiting"],
      ["short", "Short: 247 available, all on order", "blocked"],
    ] as const) {
      server.use(
        getMasterDataItemMockHandler(
          itemRecord({ availability, inventory: "0", availableStock: "247" }),
        ),
      );
      const view = renderAt("/master-data/items/I-0004");
      expect(await screen.findByText(words)).toHaveAttribute(
        "data-family",
        family,
      );
      view.unmount();
    }
    // With some on hand, or nothing available at all, there is no more to say.
    for (const [stock, words] of [
      [{ inventory: "1", availableStock: "247" }, "247 available"],
      [{ inventory: "0", availableStock: "0" }, "0 available"],
    ] as const) {
      server.use(
        getMasterDataItemMockHandler(
          itemRecord({ availability: "ok", ...stock }),
        ),
      );
      const view = renderAt("/master-data/items/I-0004");
      expect(await screen.findByText(words)).toHaveAttribute(
        "data-family",
        "ready",
      );
      view.unmount();
    }
  });

  it("calls a line covered by its approved SPR's purchase order, until that has come", async () => {
    const user = userEvent.setup();
    await load();
    const waiting = must(shortItem.data.orderLines[0]);
    const covered = (purchaseOrderStatus: "open" | "received") =>
      itemRecord({
        availability: "low",
        inventory: "176",
        qtyOnSalesOrder: "176",
        qtyOnPurchOrder: "0",
        availableStock: "0",
        orderLines: [
          {
            ...waiting,
            heldOut: false,
            shortfall: {
              state: "covered",
              ordered: "146",
              availableStock: "46",
              shortBy: "100",
              sprRecordNo: "SPR-0009",
              purchaseOrderNo: "PO-0033",
              purchaseOrderStatus,
            },
          },
        ],
        sprs: [
          {
            recordNo: "SPR-0009",
            navisionNo: "PO-0033",
            purchaseOrderStatus,
            orderNo: "SO-0012",
            state: "ordered",
            quantity: "100",
            needBy: "2026-11-05",
            requestedBy: "Synthetic Manager",
          },
        ],
      });
    server.use(getMasterDataItemMockHandler(covered("received")));
    const first = renderAt("/master-data/items/I-0004");
    expect(await screen.findByText("Low: 0 available")).toBeVisible();
    // Nothing covers it any more: the line says what the order says elsewhere.
    expect(screen.getByText("Waiting for SPR")).toHaveAttribute("data-tone");
    expect(screen.getByText("PO-0033")).not.toBeVisible();
    expect(screen.queryByText(/Short by|Covered by/)).toBeNull();
    await user.click(screen.getByText("1 SPR"));
    expect(screen.getByText("PO-0033")).toBeVisible();
    expect(screen.getByText("Received")).toBeVisible();
    expect(await axeViolations(first.container)).toEqual([]);
    first.unmount();

    server.use(getMasterDataItemMockHandler(covered("open")));
    renderAt("/master-data/items/I-0004");
    expect(await screen.findByText("Covered by PO-0033")).toBeVisible();
    // The order's own status stays beside it: a covered line still has one.
    expect(screen.getByText("Waiting for SPR")).toBeVisible();
  });

  it("says how late an order that needs it is", async () => {
    await load();
    const [waiting, fine] = shortItem.data.orderLines;
    const overdue = {
      daysOverdue: 3,
      what: "Payment",
      dueDate: "2026-11-01",
    };
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          orderLines: [
            { ...must(waiting), overdue },
            { ...must(fine), overdue },
          ],
        }),
      ),
    );
    renderAt("/master-data/items/I-0004");
    const list = await screen.findByRole("table", {
      name: "Open orders that need this item",
    });
    const [, short, late] = within(list).getAllByRole("row");
    expect(must(short)).toHaveTextContent(/Short by 100.*3 days late/);
    expect(must(late)).toHaveTextContent(/3 days late.*Payment/);
  });

  it("says plainly that no order needs it, and shows no line for what there is none of", async () => {
    await load();
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          availability: "ok",
          orderLines: [],
          salesOrderBreakdown: {
            listed: "0",
            heldOut: "0",
            heldOutCounted: false,
          },
        }),
      ),
    );
    renderAt("/master-data/items/I-0004");
    expect(
      await screen.findByText("No open order needs this item."),
    ).toBeVisible();
    expect(screen.queryByText(/open purchase order/)).toBeNull();
    expect(screen.queryByText(/^\d+ SPR/)).toBeNull();
  });

  it("keeps what is on order behind one line, with the late delivery marked", async () => {
    const user = userEvent.setup();
    await load();
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          purchaseLines: [
            purchaseLine({ daysOverdue: 9, expectedReceiptDate: "2026-11-02" }),
            purchaseLine({ purchaseOrderNo: "PO-0050" }),
          ],
        }),
      ),
    );
    renderAt("/master-data/items/I-0004");
    await user.click(await screen.findByText("2 open purchase orders"));
    const list = screen.getByRole("table", {
      name: "Open purchase orders for this item",
    });
    const [, late, next] = within(list).getAllByRole("row");
    expect(must(late)).toHaveTextContent(/PO-0041.*9 days late 2 Nov 2026/);
    expect(must(next)).toHaveTextContent(/PO-0050.*24 Nov 2026/);
    expect(must(next)).not.toHaveTextContent("late");
  });

  it("says on a phone what its purchase orders and SPRs say on a laptop", async () => {
    onAPhone();
    await load();
    server.use(
      getMasterDataItemMockHandler(
        itemRecord({
          purchaseLines: [
            purchaseLine({ sprRecordNo: "SPR-0009" }),
            purchaseLine({
              purchaseOrderNo: "PO-0050",
              unitCost: hidden("item.unitCost", "role"),
            }),
          ],
          sprs: [
            ["open", "ordered"] as const,
            ["received", "ordered"] as const,
            [null, "approved"] as const,
            [null, "suggested"] as const,
          ].map(([purchaseOrderStatus, state], at) => ({
            recordNo: `SPR-001${String(at)}`,
            navisionNo: purchaseOrderStatus && "PO-0033",
            purchaseOrderStatus,
            orderNo: "SO-0012",
            state,
            quantity: "100",
            needBy: "2026-11-05",
            requestedBy: state === "suggested" ? null : "Synthetic Manager",
          })),
        }),
      ),
    );
    renderAt("/master-data/items/I-0004", "FINANCE");
    await screen.findByText("2 open purchase orders");
    const firstCells = (name: string) =>
      within(screen.getByRole("table", { name, hidden: true }))
        .getAllByRole("row", { hidden: true })
        .slice(1)
        .map((row) => row.querySelector("td")?.textContent);
    expect(firstCells("Open purchase orders for this item")).toEqual([
      "PO-0041SPR-0009300 units, USD 12.00 each, ordered 20 Oct 2026",
      // A cost that the role may not see is not spoken of.
      "PO-0050300 units, ordered 20 Oct 2026",
    ]);
    const rest =
      "for SO-0012, requested by Synthetic Manager, needed by 5 Nov 2026";
    expect(firstCells("SPRs for this item")).toEqual([
      `SPR-0010Ordered${rest}, PO-0033 on order`,
      `SPR-0011Ordered${rest}, PO-0033 received`,
      `SPR-0012Approved${rest}`,
      // Nobody has asked for it yet.
      "SPR-0013Suggestedfor SO-0012, needed by 5 Nov 2026",
    ]);
  });

  // A column empty on every row says nothing; a number from an SPR opens it.
  it("shows the SPR of its purchase orders only when one came from an SPR", async () => {
    const user = userEvent.setup();
    await load();
    const heads = async () => {
      await user.click(await screen.findByText(/open purchase order/));
      const list = screen.getByRole("table", {
        name: "Open purchase orders for this item",
      });
      return within(list)
        .getAllByRole("columnheader")
        .map((head) => head.textContent);
    };
    const answer = (sprRecordNo: string | null) => {
      server.use(
        getMasterDataItemMockHandler(
          itemRecord({
            purchaseLines: [
              purchaseLine(),
              purchaseLine({ purchaseOrderNo: "PO-0050", sprRecordNo }),
            ],
          }),
        ),
      );
    };
    answer(null);
    const first = renderAt("/master-data/items/I-0004");
    expect(await heads()).toEqual([
      "No.",
      "Expected",
      "Order date",
      "To arrive",
      "Unit cost",
    ]);
    first.unmount();

    answer("SPR-20261102-0001");
    renderAt("/master-data/items/I-0004");
    expect((await heads()).slice(0, 3)).toEqual(["No.", "SPR", "Expected"]);
  });

  it("shows a hidden cost as hidden, with no value, beside the price", async () => {
    const user = userEvent.setup();
    await load();
    server.use(getMasterDataItemMockHandler(shortItem));
    renderAt("/master-data/items/I-0004");
    await user.click(await screen.findByText("Price and details"));
    expect(screen.getByText("USD 250.00")).toBeVisible();
    expect(screen.getAllByRole("img", { name: "Hidden" })).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "Synthetic Vendor One" }),
    ).toHaveAttribute("href", "/master-data/vendors/V-0001");
  });
});

describe("a vendor", () => {
  const bank = (masked: boolean, code = "MAIN") => {
    const field = (name: string, value: string) =>
      masked ? hidden(name, "bankDetails") : shown(name, value);
    return {
      code,
      bankName: field("vendor.bankName", "Example Test Bank"),
      bankAccountNo: field("vendor.bankAccountNo", `000-TEST-${code}`),
      swiftCode: field("vendor.swiftCode", "TESTSGS0"),
      iban: field("vendor.iban", "XX00TEST0000000001"),
    };
  };

  it("leads with a late delivery and what Spectra owes, then its purchase orders in one list", async () => {
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          openPurchaseOrders: [
            purchaseOrder("PO-0049", {
              daysOverdue: 5,
              expectedReceiptDate: "2026-11-06",
            }),
            purchaseOrder("PO-0072"),
          ],
        }),
      ),
    );
    const view = renderAt("/master-data/vendors/V-0001");
    expect(
      await screen.findByRole("heading", { level: 2, name: "1 delivery late" }),
    ).toHaveAttribute("data-tone", "late");
    expect(screen.getByText("Spectra owes")).toBeVisible();
    expect(screen.getByText("USD 1,200.00")).toBeVisible();
    const list = screen.getByRole("table", {
      name: "Open purchase orders for this vendor",
    });
    const [, late, next] = within(list).getAllByRole("row");
    expect(must(late)).toHaveTextContent(/PO-0049.*5 days late 6 Nov 2026/);
    expect(must(next)).toHaveTextContent(/PO-0072.*20 Nov 2026/);
    expect(must(next)).not.toHaveTextContent("late");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("says plainly that nothing is on order", async () => {
    await load();
    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    renderAt("/master-data/vendors/V-0001");
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Nothing on order",
      }),
    ).toHaveAttribute("data-tone", "calm");
    expect(
      screen.getByText("Nothing is on order with this vendor."),
    ).toBeVisible();
  });

  it("folds its items away, and the line says how many are short or low", async () => {
    const user = userEvent.setup();
    await load();
    const item = (no: string, availability: "short" | "low" | "ok") => ({
      no,
      description: `Synthetic switch ${no}`,
      vendorItemNo: `VN-${no}`,
      availableStock: "14",
      availability,
    });
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          items: [
            item("I-0004", "short"),
            item("I-0007", "low"),
            item("I-0008", "low"),
            item("I-0001", "ok"),
          ],
        }),
      ),
    );
    const view = renderAt("/master-data/vendors/V-0001");
    const line = await screen.findByText("4 items supplied: 1 short, 2 low");
    expect(screen.getByText("Synthetic switch I-0004")).not.toBeVisible();
    await user.click(line);
    expect(screen.getByText("Synthetic switch I-0004")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "See them in Items" }),
    ).toHaveAttribute("href", "/master-data/items?vendor=V-0001");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("names no problem on the line while every item is fine", async () => {
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          items: [
            {
              no: "I-0001",
              description: "Synthetic switch",
              vendorItemNo: "VN-1",
              availableStock: "80",
              availability: "ok",
            },
          ],
        }),
      ),
    );
    renderAt("/master-data/vendors/V-0001");
    expect(await screen.findByText("1 item supplied")).toBeVisible();
  });

  it("says on a phone what its purchase orders say on a laptop", async () => {
    onAPhone();
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          openPurchaseOrders: [
            purchaseOrder("PO-0001"),
            purchaseOrder("PO-0002", {
              sprRecordNo: "SPR-20261102-0001",
              total: hidden("item.unitCost", "role"),
            }),
          ],
        }),
      ),
    );
    renderAt("/master-data/vendors/V-0001");
    const table = await screen.findByRole("table", {
      name: "Open purchase orders for this vendor",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((head) => head.textContent),
    ).toEqual(["No.", "Expected"]);
    const [, first, second] = within(table).getAllByRole("row");
    expect(must(first)).toHaveTextContent(
      "PO-0001120 units, USD 2,400.00, ordered 2 Nov 2026",
    );
    expect(must(second)).toHaveTextContent(
      "PO-0002SPR-20261102-0001120 units, ordered 2 Nov 2026",
    );
  });

  // A column empty on every row says nothing; a number from an SPR opens it.
  it("shows the SPR column only when a purchase order came from an SPR", async () => {
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({ openPurchaseOrders: [purchaseOrder("PO-0001")] }),
      ),
    );
    const first = renderAt("/master-data/vendors/V-0001");
    expect(await screen.findByText("PO-0001")).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "SPR" })).toBeNull();
    first.unmount();

    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({
          openPurchaseOrders: [
            purchaseOrder("PO-0001"),
            purchaseOrder("PO-0002", { sprRecordNo: "SPR-20261102-0001" }),
          ],
        }),
      ),
    );
    renderAt("/master-data/vendors/V-0001");
    expect(
      await screen.findByRole("columnheader", { name: "SPR" }),
    ).toBeVisible();
  });

  it("shows Finance the bank account behind its line, with who may see it as a plain mark and not a warning", async () => {
    const user = userEvent.setup();
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({ bankAccounts: [bank(false)] }),
      ),
    );
    const view = renderAt("/master-data/vendors/V-0001", "FINANCE");
    const line = await screen.findByText("Bank account");
    expect(screen.getByText("000-TEST-MAIN")).not.toBeVisible();
    await user.click(line);
    expect(screen.getByText("000-TEST-MAIN")).toBeVisible();
    expect(screen.getByText("Example Test Bank")).toBeVisible();
    expect(screen.getByText("Finance only")).toBeVisible();
    expect(screen.queryByText("Restricted")).toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("shows each of two accounts, and the line counts them", async () => {
    const user = userEvent.setup();
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({ bankAccounts: [bank(false), bank(false, "SECOND")] }),
      ),
    );
    renderAt("/master-data/vendors/V-0001", "FINANCE");
    await user.click(await screen.findByText("2 bank accounts"));
    expect(screen.getByText("000-TEST-MAIN")).toBeVisible();
    expect(screen.getByText("000-TEST-SECOND")).toBeVisible();
    expect(screen.getAllByText("Finance only")).toHaveLength(1);
  });

  it("shows the empty text and no Finance only mark for a vendor with no bank account, whoever asks", async () => {
    const user = userEvent.setup();
    await load();
    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    renderAt("/master-data/vendors/V-0001", "WAREHOUSE");
    await user.click(await screen.findByText("Bank account"));
    expect(
      screen.getByText("No bank account is on file for this vendor."),
    ).toBeVisible();
    expect(screen.queryByText("Finance only")).toBeNull();
  });

  it("gives a role that may not see the bank account one line with the reason, and no dots", async () => {
    const user = userEvent.setup();
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({ bankAccounts: [bank(true)] }),
      ),
    );
    const view = renderAt("/master-data/vendors/V-0001", "WAREHOUSE");
    await user.click(await screen.findByText("Bank account"));
    expect(
      screen.getByText(
        "Bank details are hidden unless your role handles payments.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/TEST/)).toBeNull();
    expect(screen.queryByText("Finance only")).toBeNull();
    expect(screen.queryByRole("img", { name: "Hidden" })).toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("hides what Spectra owes from a role that never prices", async () => {
    await load();
    server.use(
      getMasterDataVendorMockHandler(
        vendorRecord({ balanceLcy: hidden("vendor.balanceLcy", "role") }),
      ),
    );
    renderAt("/master-data/vendors/V-0001", "WAREHOUSE");
    await screen.findByText("Spectra owes");
    expect(screen.getByRole("img", { name: "Hidden" })).toBeVisible();
    expect(screen.queryByText(/USD \d/)).toBeNull();
  });
});

describe("a customer", () => {
  it("leads with its late order in a sentence, with the date as every page writes it", async () => {
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    const view = renderAt("/master-data/customers/C-0003");
    expect(
      await screen.findByRole("heading", { level: 2, name: "1 order late" }),
    ).toHaveAttribute("data-tone", "late");
    expect(
      screen.getByText(
        "SO-0024 is 11 days late. Bill of lading was due on 22 Oct 2026.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/2026-10-22/)).toBeNull();
    expect(screen.getByText("Credit used")).toBeVisible();
    expect(screen.getByText("of USD 108,000.00")).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("folds away the address, the tax number and the terms", async () => {
    const user = userEvent.setup();
    await load();
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt("/master-data/customers/C-0003");
    const line = await screen.findByText("Address, tax number and terms");
    expect(screen.getByText("INZZ00000000001")).not.toBeVisible();
    await user.click(line);
    expect(
      screen.getByText(
        "12 Synthetic Road, Unit 3A, Mumbai, Maharashtra, 400001, India",
      ),
    ).toBeVisible();
    expect(screen.getByText("INZZ00000000001")).toBeVisible();
    expect(screen.getByText("30% deposit")).toBeVisible();
    expect(screen.queryByText(/price group/i)).toBeNull();
  });

  it("hides the credit limit and balance from a role that never prices", async () => {
    await load();
    server.use(
      getMasterDataCustomerMockHandler(
        customerRecord({
          creditLimitLcy: hidden("customer.creditLimitLcy", "role"),
          balanceLcy: hidden("customer.balanceLcy", "role"),
        }),
      ),
    );
    const view = renderAt("/master-data/customers/C-0003", "WAREHOUSE");
    await screen.findByRole("heading", { name: "Synthetic Traders" });
    expect(screen.queryByText(/108,000/)).toBeNull();
    // Two figures of one thing: one mark says it.
    expect(screen.getAllByRole("img", { name: "Hidden" })).toHaveLength(1);
    expect(await axeViolations(view.container)).toEqual([]);
  });
});
