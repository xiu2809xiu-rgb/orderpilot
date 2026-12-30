import type { OrderStatus, Role } from "@orderpilot/shared";
import type { SampleScreenState } from "@orderpilot/synthetic-data";

/**
 * What an update tells a customer about their order, in whole sentences. The
 * labels our staff see ("Waiting for SPR approval", "Shipped, AWB overdue")
 * name our own steps and never reach a draft (#710).
 */
export interface CustomerWords {
  /** Where the order stands, or null for a state that is ours alone, such as a hold. */
  readonly status: string | null;
  /** When it ships or when it shipped, or null when there is nothing to say. */
  readonly shipping: string | null;
}

export interface ShipDates {
  /** The date on the order: when it was expected to ship. */
  readonly expected: string | null;
  /** The day the goods left, or null where nothing recorded it. */
  readonly shippedOn: string | null;
  readonly today: string;
}

/** What an update may say about the ship date in a state. */
type Shipping = "expected" | "not-confirmed" | "shipped" | "nothing";

type State = readonly [status: string | null, shipping: Shipping];

const RECEIVED: State = ["We have received your order.", "expected"];
const PREPARING_THE_PI: State = [
  "We are preparing the proforma invoice for your order.",
  "expected",
];
const WAITING_FOR_PAYMENT: State = [
  "We have sent you the proforma invoice, and we are waiting for your payment.",
  "expected",
];
const IN_THE_WAREHOUSE: State = [
  "Your order is with our warehouse.",
  "expected",
];
const SHIPPED: State = ["Your order has shipped.", "shipped"];
const SHIPPED_WITHOUT_PAPERS: State = [
  "Your order has shipped, and we are waiting for its shipping documents.",
  "shipped",
];
const COMPLETE: State = ["Your order is complete.", "shipped"];
/**
 * Nothing in it is for the customer, so the update says that the order is
 * being handled. A date on an order that waits for stock, or for one of us to
 * decide, may not hold, so none is given.
 */
const OURS_ALONE: State = [null, "not-confirmed"];

// Both tables name every state, so a new one does not compile until somebody
// has chosen what a customer reads.
const OF_ORDER: Readonly<Record<OrderStatus, State>> = {
  Received: RECEIVED,
  Confirmed: ["We are checking our stock for your order.", "expected"],
  StockChecked: PREPARING_THE_PI,
  AwaitingSpr: OURS_ALONE,
  SprApproved: PREPARING_THE_PI,
  AwaitingPayment: WAITING_FOR_PAYMENT,
  Paid: [
    "We have received your payment, and your order is with our warehouse.",
    "expected",
  ],
  Packing: ["Your order is packed.", "expected"],
  Invoiced: ["Your order is packed and invoiced.", "expected"],
  Released: SHIPPED,
  AwaitingShippingDocuments: SHIPPED_WITHOUT_PAPERS,
  Closed: COMPLETE,
  OnHold: OURS_ALONE,
  Cancelled: ["Your order is cancelled.", "nothing"],
};

const OF_SAMPLE: Readonly<Record<SampleScreenState, State>> = {
  "sample-po-received": RECEIVED,
  "sample-extracted-awaiting-review": RECEIVED,
  "sample-short-stock": OURS_ALONE,
  "sample-pending-approval": OURS_ALONE,
  "sample-pi-to-send": PREPARING_THE_PI,
  "sample-awaiting-payment": WAITING_FOR_PAYMENT,
  // Most of these pay on credit terms, so it does not thank them for a payment.
  "sample-ready-to-pick": IN_THE_WAREHOUSE,
  "sample-packing-list-mismatch": OURS_ALONE,
  "sample-awb-overdue": SHIPPED_WITHOUT_PAPERS,
  "sample-shipped": SHIPPED,
  "sample-invoiced": ["Your order has shipped and is invoiced.", "shipped"],
  "sample-closed": COMPLETE,
};

const NOT_CONFIRMED = "The ship date is not confirmed yet.";

const DAY = new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** "2026-12-17" as "17 Dec 2026", the way every screen writes a day. */
export function dayInWords(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`));
}

function shippingOf(shipping: Shipping, dates: ShipDates): string | null {
  switch (shipping) {
    case "nothing":
      return null;
    case "not-confirmed":
      return NOT_CONFIRMED;
    case "shipped":
      return dates.shippedOn === null
        ? null
        : `The goods shipped on ${dayInWords(dates.shippedOn)}.`;
    case "expected":
      // A date that has passed with the goods still here tells nobody anything.
      return dates.expected === null || dates.expected < dates.today
        ? NOT_CONFIRMED
        : `The expected ship date is ${dayInWords(dates.expected)}.`;
  }
}

function said([status, shipping]: State, dates: ShipDates): CustomerWords {
  return { status, shipping: shippingOf(shipping, dates) };
}

/** The state for the customer, given which of our teams the order waits on. */
function stateOf(status: OrderStatus, waitsOn: Role): State {
  // No prepayment is due, so nothing waits for the customer.
  if (status === "AwaitingPayment" && waitsOn === "WAREHOUSE") {
    return IN_THE_WAREHOUSE;
  }
  // Support prepares the proforma invoice. With another team the order still
  // waits for more stock or for an approval.
  if (
    (status === "StockChecked" || status === "SprApproved") &&
    waitsOn !== "SUPPORT"
  ) {
    return OURS_ALONE;
  }
  return OF_ORDER[status];
}

/** For an order that area 2's workflow runs. */
export function wordsOfOrder(
  status: OrderStatus,
  waitsOn: Role,
  dates: ShipDates,
): CustomerWords {
  return said(stateOf(status, waitsOn), dates);
}

/** For a sample order that no workflow runs: its states are the demo's own. */
export function wordsOfSample(
  state: SampleScreenState,
  dates: ShipDates,
): CustomerWords {
  return said(OF_SAMPLE[state], dates);
}

/**
 * For an order with no state to go by: one entered here that no workflow runs,
 * a state this app does not know, or a sample that is not in the set.
 */
export const WORDS_WITHOUT_STATE: CustomerWords = {
  status: null,
  shipping: NOT_CONFIRMED,
};
