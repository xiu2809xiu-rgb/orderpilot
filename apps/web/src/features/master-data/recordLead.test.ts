import { beforeAll, describe, expect, it } from "vitest";
import type { CustomerDetail, ItemDetail } from "@orderpilot/shared";
import i18n from "@/i18n";
import { customerLead } from "./customerLead";
import { itemLead } from "./itemLead";
import {
  coverOf,
  customerOrder,
  load,
  purchaseOrder,
} from "./masterDataTestKit";
import { units } from "./units";
import { vendorLead } from "./vendorLead";

beforeAll(load);

const words = () => i18n.getFixedT("en", "master-data");

describe("what a customer's page says first", () => {
  const lead = (orders: CustomerDetail["orders"]) =>
    customerLead({ orders }, words());
  const late = (orderNo: string, daysOverdue: number) =>
    customerOrder(orderNo, {
      overdue: { daysOverdue, what: "Bill of lading", dueDate: "2026-10-22" },
    });

  it("counts the late orders, and says what the first of them waits for", () => {
    expect(lead([late("SO-0024", 11), customerOrder("SO-0031")])).toEqual({
      sentence: "1 order late",
      tone: "late",
      note: "SO-0024 is 11 days late. Bill of lading was due on 22 Oct 2026.",
    });
    expect(lead([late("SO-0024", 11), late("SO-0040", 1)])).toMatchObject({
      sentence: "2 orders late",
      note: "SO-0024 is 11 days late. Bill of lading was due on 22 Oct 2026.",
    });
  });

  it("says one day as one day", () => {
    expect(lead([late("SO-0024", 1)]).note).toBe(
      "SO-0024 is 1 day late. Bill of lading was due on 22 Oct 2026.",
    );
  });

  it("says how many are to ship when none is late, and which is next", () => {
    expect(
      lead([
        customerOrder("SO-0031", { shipmentDate: null }),
        customerOrder("SO-0032", { shipmentDate: "2026-12-04" }),
      ]),
    ).toEqual({
      sentence: "2 orders to ship",
      tone: "calm",
      note: "Next: SO-0032, ship date 4 Dec 2026.",
    });
    expect(lead([customerOrder("SO-0031")]).sentence).toBe("1 order to ship");
  });

  it("names no next order when none has a ship date", () => {
    expect(lead([customerOrder("SO-0031", { shipmentDate: null })])).toEqual({
      sentence: "1 order to ship",
      tone: "calm",
      note: null,
    });
  });

  it("says plainly that there is nothing to ship", () => {
    expect(lead([])).toEqual({
      sentence: "Nothing to ship",
      tone: "calm",
      note: null,
    });
  });
});

describe("what a vendor's page says first", () => {
  it("counts the late deliveries, and says how late the first of them is", () => {
    const openPurchaseOrders = [
      purchaseOrder("PO-0049", {
        daysOverdue: 5,
        expectedReceiptDate: "2026-11-06",
      }),
      purchaseOrder("PO-0071", { daysOverdue: 1 }),
      purchaseOrder("PO-0072"),
    ];
    expect(vendorLead({ openPurchaseOrders }, words())).toEqual({
      sentence: "2 deliveries late",
      tone: "late",
      note: "PO-0049 is 5 days late. Expected on 6 Nov 2026: 120 units.",
    });
  });

  it("says one of each as one", () => {
    const late = purchaseOrder("PO-0049", {
      daysOverdue: 1,
      outstandingQuantity: "1",
    });
    expect(vendorLead({ openPurchaseOrders: [late] }, words())).toMatchObject({
      sentence: "1 delivery late",
      note: "PO-0049 is 1 day late. Expected on 20 Nov 2026: 1 unit.",
    });
  });

  it("says when the next one comes while none is late", () => {
    const openPurchaseOrders = [purchaseOrder("PO-0072")];
    expect(vendorLead({ openPurchaseOrders }, words())).toEqual({
      sentence: "Next delivery on 20 Nov 2026",
      tone: "calm",
      note: "PO-0072, 120 units",
    });
  });

  it("says plainly that nothing is on order", () => {
    expect(vendorLead({ openPurchaseOrders: [] }, words())).toEqual({
      sentence: "Nothing on order",
      tone: "calm",
      note: null,
    });
  });
});

describe("what an item's page says first", () => {
  const lead = (
    cover: Partial<ItemDetail["cover"]> = {},
    stock: Partial<Omit<Parameters<typeof itemLead>[0], "cover">> = {},
  ) =>
    itemLead(
      {
        inventory: "120",
        qtyOnSalesOrder: "0",
        qtyOnPurchOrder: "0",
        salesOrderBreakdown: {
          listed: "0",
          heldOut: "0",
          heldOutCounted: false,
        },
        ...stock,
        cover: coverOf(cover),
      },
      words(),
    );
  const NO_FIGURE = { monthsOfCover: null, runsOutOn: null };

  it("says how long the stock lasts and until which day, and what that stands on", () => {
    expect(lead()).toEqual({
      sentence: "Stock lasts 1.2 months, until 8 Dec 2026",
      tone: "calm",
      note: "120 on hand. 300 sold in the last three full months.",
    });
  });

  it("says that goods on order are not in the figure, be there more of them than on hand or not", () => {
    for (const [qtyOnPurchOrder, expected] of [
      ["1", "1 on order, not counted."],
      ["1400", "1,400 on order, not counted."],
    ] as const) {
      expect(lead({}, { qtyOnPurchOrder }).note).toBe(
        `120 on hand. 300 sold in the last three full months. ${expected}`,
      );
    }
  });

  it.each([
    ["120", "120", "0", false, true],
    ["119", "119", "0", false, false],
    // Those that no purchase order covers yet are beside the source's figure.
    ["30", "30", "90", false, true],
    ["30", "30", "89", false, false],
    // Or in it, and then they are not added twice.
    ["119", "29", "90", true, false],
    ["120", "30", "90", true, true],
    // An order entered in OrderPilot is on the page, and not in that figure.
    ["0", "120", "0", false, true],
    ["0", "119", "0", false, false],
    ["30", "60", "60", false, true],
    ["30", "60", "59", false, false],
    ["90", "60", "60", true, true],
    // The source's figure counts too when the page lists fewer.
    ["120", "0", "0", false, true],
    ["60", "0", "60", false, true],
    ["60", "0", "59", false, false],
  ])(
    "with 120 on hand, %s on sales orders, %s on the page and %s that wait (counted: %s), says that open orders need all: %s",
    (qtyOnSalesOrder, listed, heldOut, heldOutCounted, needed) => {
      const { sentence, note } = lead(
        {},
        {
          qtyOnSalesOrder,
          qtyOnPurchOrder: "15",
          salesOrderBreakdown: { listed, heldOut, heldOutCounted },
        },
      );
      expect(sentence).toBe("Stock lasts 1.2 months, until 8 Dec 2026");
      expect(note).toBe(
        needed
          ? "120 on hand, all needed by open orders. 300 sold in the last three full months. 15 on order, not counted."
          : "120 on hand. 300 sold in the last three full months. 15 on order, not counted.",
      );
    },
  );

  it.each([
    [
      "sold none",
      { ...NO_FIGURE, state: "unsold", sold3m: "0.00" },
      "15 on order. Without sales, how long it lasts is not known.",
    ],
    [
      "is new",
      {
        ...NO_FIGURE,
        state: "new",
        sold3m: "38.00",
        firstSoldIn: "2026-09",
      },
      "38 sold in the last three full months, the first in September 2026. 15 on order.",
    ],
    [
      "has sales that could not be read",
      { ...NO_FIGURE, state: "unread", sold3m: null, runRate3m: null },
      "15 on order. What it sold could not be read.",
    ],
  ] as const)(
    "says that open orders need all of an item that %s too",
    (_which, cover, rest) => {
      const needed = {
        qtyOnPurchOrder: "15",
        salesOrderBreakdown: {
          listed: "120",
          heldOut: "0",
          heldOutCounted: false,
        },
      };
      expect(lead(cover, needed).note).toBe(
        `120 on hand, all needed by open orders. ${rest}`,
      );
      expect(lead(cover, { qtyOnPurchOrder: "15" }).note).toBe(
        `120 on hand. ${rest}`,
      );
    },
  );

  it("gives the day alone when the stock is gone before the figure can say", () => {
    expect(
      lead({ monthsOfCover: "0.0", runsOutOn: "2026-11-03" }).sentence,
    ).toBe("Stock lasts until 3 Nov 2026");
  });

  it("does not count on for more than ten years", () => {
    expect(lead({ monthsOfCover: "135.0", runsOutOn: null }).sentence).toBe(
      "Stock lasts more than ten years",
    );
  });

  it("says that none is left, as a warning, and what is on its way", () => {
    const out = {
      state: "out",
      monthsOfCover: "0.0",
      runsOutOn: null,
    } as const;
    expect(lead(out, { inventory: "0", qtyOnPurchOrder: "247" })).toEqual({
      sentence: "No stock left",
      tone: "low",
      note: "300 sold in the last three full months. 247 on order.",
    });
    expect(lead(out, { inventory: "0" }).note).toBe(
      "300 sold in the last three full months.",
    );
  });

  it("says so too of an item that sold none, or whose sales could not be read", () => {
    const unsold = { ...NO_FIGURE, state: "unsold", sold3m: "0.00" } as const;
    expect(lead(unsold, { inventory: "0", qtyOnPurchOrder: "50" })).toEqual({
      sentence: "No stock left",
      tone: "low",
      note: "0 sold in the last three full months. 50 on order.",
    });
    const unread = { ...NO_FIGURE, state: "unread", sold3m: null } as const;
    expect(lead(unread, { inventory: "-4" })).toEqual({
      sentence: "No stock left",
      tone: "low",
      note: "What it sold could not be read.",
    });
    expect(lead(unread, { inventory: "0", qtyOnPurchOrder: "50" }).note).toBe(
      "50 on order. What it sold could not be read.",
    );
  });

  it("says that nothing was sold, and that nobody can say how long it lasts", () => {
    const unsold = { ...NO_FIGURE, state: "unsold", sold3m: "0.00" } as const;
    expect(lead(unsold, { qtyOnPurchOrder: "364" })).toEqual({
      sentence: "Nothing sold in the last three full months",
      tone: "calm",
      note: "120 on hand. 364 on order. Without sales, how long it lasts is not known.",
    });
    expect(lead(unsold).note).toBe(
      "120 on hand. Without sales, how long it lasts is not known.",
    );
  });

  it("says that an item is too new, how many it sold and since which month", () => {
    expect(
      lead({
        ...NO_FIGURE,
        state: "new",
        sold3m: "38.00",
        firstSoldIn: "2026-09",
      }),
    ).toEqual({
      sentence: "Too new to say how long stock lasts",
      tone: "calm",
      note: "120 on hand. 38 sold in the last three full months, the first in September 2026.",
    });
  });

  it("says that the sales could not be read, and gives no figure of them", () => {
    expect(
      lead(
        { ...NO_FIGURE, state: "unread", sold3m: null, runRate3m: null },
        { qtyOnPurchOrder: "15" },
      ),
    ).toEqual({
      sentence: "Not known how long stock lasts",
      tone: "calm",
      note: "120 on hand. 15 on order. What it sold could not be read.",
    });
  });
});

describe("a quantity in units", () => {
  it.each([
    ["1", "1 unit"],
    ["1.00", "1 unit"],
    ["0", "0 units"],
    ["1234", "1,234 units"],
  ])("writes %s as %s", (quantity, expected) => {
    expect(units(words(), quantity)).toBe(expected);
  });
});
