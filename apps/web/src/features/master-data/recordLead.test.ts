import { beforeAll, describe, expect, it } from "vitest";
import type { CustomerDetail, ItemDetail } from "@orderpilot/shared";
import i18n from "@/i18n";
import { customerLead } from "./customerLead";
import { itemLead } from "./itemLead";
import {
  customerOrder,
  load,
  purchaseOrder,
  shortItem,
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
  const [waiting, fine] = shortItem.data
    .orderLines as unknown as ItemDetail["orderLines"];
  if (!waiting || !fine) throw new Error("the kit has two lines");
  const lead = (patch: Partial<ItemDetail>) =>
    itemLead(
      {
        availability: "ok",
        availableStock: "46",
        orderLines: [fine],
        ...patch,
      },
      words(),
    );

  it("says how much one order is short by, and which one", () => {
    expect(
      lead({ availability: "short", orderLines: [waiting, fine] }),
    ).toEqual({
      sentence: "Short by 100",
      tone: "late",
      note: "SO-0012 needs 146, with 46 available.",
    });
  });

  it("counts the orders and adds up nothing when several are short", () => {
    const second = { ...waiting, orderNo: "SO-0019" };
    expect(lead({ orderLines: [waiting, second] })).toEqual({
      sentence: "2 orders are short",
      tone: "late",
      note: "SO-0012 needs 146, with 46 available.",
    });
  });

  it("is calm about an order that an approved SPR covers", () => {
    const { shortfall } = waiting;
    if (!shortfall) throw new Error("the kit's first line is short");
    const covered = {
      ...waiting,
      shortfall: { ...shortfall, state: "covered" as const },
    };
    expect(lead({ orderLines: [covered] })).toEqual({
      sentence: "46 available",
      tone: "calm",
      note: null,
    });
  });

  it("still says short when the source names no order for it", () => {
    expect(lead({ availability: "short", availableStock: "-12" })).toEqual({
      sentence: "Short: -12 available",
      tone: "late",
      note: null,
    });
  });

  it("says low, and what counts as low", () => {
    expect(lead({ availability: "low", availableStock: "14" })).toEqual({
      sentence: "Low: 14 available",
      tone: "low",
      note: "Under 25 counts as low.",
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
