import {
  ORDER_STATUSES,
  type OrderStatus,
  type Role,
} from "@orderpilot/shared";
import {
  SAMPLE_SCREEN_STATES,
  type SampleScreenState,
} from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { goodsLeftOf } from "../../workflows/domain/order-state-machine.js";
import {
  dayInWords,
  WORDS_WITHOUT_STATE,
  wordsOfOrder,
  wordsOfSample,
  type ShipDates,
} from "./customer-words.js";

const dates: ShipDates = {
  expected: "2027-01-08",
  shippedOn: "2026-12-17",
  today: "2026-12-31",
};

const EXPECTED = "The expected ship date is 8 Jan 2027.";
const SHIPPED = "The goods shipped on 17 Dec 2026.";
const NOT_CONFIRMED = "The ship date is not confirmed yet.";

type Words = readonly [status: string | null, shipping: string | null];

// Both lists are written out, so whoever adds a state reads here what a
// customer is told of it.
const ORDER_WORDS: Readonly<Record<OrderStatus, readonly [Role, ...Words]>> = {
  Received: ["SUPPORT", "We have received your order.", EXPECTED],
  Confirmed: [
    "PRODUCT_MANAGER",
    "We are checking our stock for your order.",
    EXPECTED,
  ],
  StockChecked: [
    "SUPPORT",
    "We are preparing the proforma invoice for your order.",
    EXPECTED,
  ],
  AwaitingSpr: ["APPROVER", null, NOT_CONFIRMED],
  SprApproved: [
    "SUPPORT",
    "We are preparing the proforma invoice for your order.",
    EXPECTED,
  ],
  AwaitingPayment: [
    "FINANCE",
    "We have sent you the proforma invoice, and we are waiting for your payment.",
    EXPECTED,
  ],
  Paid: [
    "WAREHOUSE",
    "We have received your payment, and your order is with our warehouse.",
    EXPECTED,
  ],
  Packing: ["SUPPORT", "Your order is packed.", EXPECTED],
  Invoiced: ["WAREHOUSE", "Your order is packed and invoiced.", EXPECTED],
  Released: ["SUPPORT", "Your order has shipped.", SHIPPED],
  AwaitingShippingDocuments: [
    "LOGISTICS",
    "Your order has shipped, and we are waiting for its shipping documents.",
    SHIPPED,
  ],
  Closed: ["SUPPORT", "Your order is complete.", SHIPPED],
  OnHold: ["SUPPORT", null, NOT_CONFIRMED],
  Cancelled: ["SUPPORT", "Your order is cancelled.", null],
};

const SAMPLE_WORDS: Readonly<Record<SampleScreenState, Words>> = {
  "sample-po-received": ["We have received your order.", EXPECTED],
  "sample-extracted-awaiting-review": [
    "We have received your order.",
    EXPECTED,
  ],
  "sample-short-stock": [null, NOT_CONFIRMED],
  "sample-pending-approval": [null, NOT_CONFIRMED],
  "sample-pi-to-send": [
    "We are preparing the proforma invoice for your order.",
    EXPECTED,
  ],
  "sample-awaiting-payment": [
    "We have sent you the proforma invoice, and we are waiting for your payment.",
    EXPECTED,
  ],
  "sample-ready-to-pick": ["Your order is with our warehouse.", EXPECTED],
  "sample-packing-list-mismatch": [null, NOT_CONFIRMED],
  "sample-awb-overdue": [
    "Your order has shipped, and we are waiting for its shipping documents.",
    SHIPPED,
  ],
  "sample-shipped": ["Your order has shipped.", SHIPPED],
  "sample-invoiced": ["Your order has shipped and is invoiced.", SHIPPED],
  "sample-closed": ["Your order is complete.", SHIPPED],
};

describe("what a customer is told of an order in the workflow", () => {
  it.each(ORDER_STATUSES)("%s", (status) => {
    const [waitsOn, told, shipping] = ORDER_WORDS[status];
    expect(wordsOfOrder(status, waitsOn, dates)).toEqual({
      status: told,
      shipping,
    });
  });

  it("says that goods shipped where the workflow has none left to ship, and nowhere else", () => {
    for (const status of ORDER_STATUSES) {
      const [waitsOn] = ORDER_WORDS[status];
      const gone =
        status !== "Cancelled" &&
        goodsLeftOf({ status, resumeTo: null }) === "none";
      expect(
        wordsOfOrder(status, waitsOn, dates).shipping === SHIPPED,
        status,
      ).toBe(gone);
    }
  });

  it("does not ask for a payment when none is due and the warehouse has the order", () => {
    expect(wordsOfOrder("AwaitingPayment", "WAREHOUSE", dates)).toEqual({
      status: "Your order is with our warehouse.",
      shipping: EXPECTED,
    });
  });

  it.each([
    ["StockChecked", "PRODUCT_MANAGER"],
    ["StockChecked", "APPROVER"],
    ["SprApproved", "APPROVER"],
  ] as const)(
    "does not speak of a proforma invoice while %s waits on %s",
    (status, waitsOn) => {
      expect(wordsOfOrder(status, waitsOn, dates)).toEqual(WORDS_WITHOUT_STATE);
    },
  );
});

describe("what a customer is told of a sample order", () => {
  it.each(SAMPLE_SCREEN_STATES)("%s", (state) => {
    const [told, shipping] = SAMPLE_WORDS[state];
    expect(wordsOfSample(state, dates)).toEqual({ status: told, shipping });
  });
});

describe("the ship date", () => {
  const shippingOf = (status: OrderStatus, change: Partial<ShipDates>) =>
    wordsOfOrder(status, "SUPPORT", { ...dates, ...change }).shipping;

  it("is the expected one until its day is over", () => {
    expect(shippingOf("Packing", { expected: dates.today })).toBe(
      "The expected ship date is 31 Dec 2026.",
    );
    expect(shippingOf("Packing", { expected: "2026-12-30" })).toBe(
      NOT_CONFIRMED,
    );
  });

  it("is not confirmed when the order has none", () => {
    expect(shippingOf("Packing", { expected: null })).toBe(NOT_CONFIRMED);
  });

  it("is never the expected one once the goods have left", () => {
    expect(
      shippingOf("Released", { expected: "2026-12-10", shippedOn: null }),
    ).toBeNull();
  });
});

describe("a day in words", () => {
  it.each([
    ["2026-12-17", "17 Dec 2026"],
    ["2027-01-01", "1 Jan 2027"],
    ["2026-02-28", "28 Feb 2026"],
  ])("%s is %s", (day, words) => {
    expect(dayInWords(day)).toBe(words);
  });
});
