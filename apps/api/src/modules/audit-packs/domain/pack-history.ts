import type { OrderFlow, OrderTimelineEvent } from "@orderpilot/shared";
import type { RecordedMove } from "../../workflows/domain/recorded-move.js";
import type { OrderRecord } from "../../workflows/order-record-reader.js";
import { amountInWords, dayInWords } from "./pack-words.js";

/** One line of an order's history, as the index prints it. */
export interface PackEvent {
  readonly at: Date;
  readonly what: string;
  readonly by: string;
}

type Payment = OrderFlow["payment"]["confirmations"][number];

const PAYMENT_WORDS: Readonly<Record<Payment["paymentType"], string>> = {
  prepayment: "Prepayment",
  deposit: "Deposit",
  balance: "Balance",
  "full-payment": "Full payment",
};

/** A new move of area 2's does not compile until it has its words here. */
const MOVE_WORDS: Readonly<Record<RecordedMove["type"], string>> = {
  ORDER_STARTED: "Order submitted",
  FIELDS_CONFIRMED: "Fields confirmed",
  STOCK_CHECKED: "Stock checked",
  STOCK_CHECK_UNDONE: "Stock check taken back",
  PO_REVISED: "Revised PO taken over",
  SPR_RAISED: "SPR raised",
  SPR_RAISE_WITHDRAWN: "SPR withdrawn",
  SPR_APPROVED: "SPR approved",
  SPR_REJECTED: "SPR rejected",
  SPR_DECISION_UNDONE: "Decision on the SPR taken back",
  SALES_APPROVED: "Order approved",
  SALES_APPROVAL_UNDONE: "Approval of the order taken back",
  PI_SENT: "Proforma invoice sent",
  PI_SEND_UNDONE: "Proforma invoice marked as not sent after all",
  PAYMENT_CONFIRMED: "Payment confirmed",
  PAYMENT_UNDONE: "Confirmation of the payment taken back",
  PACKING_STARTED: "Packed",
  PACKING_UNDONE: "Packing taken back",
  INVOICED: "Invoiced",
  RELEASED: "Released to the forwarder",
  SHIPPING_DETAILS_SENT: "Shipping details sent",
  SHIPPING_DOCUMENTS_RECEIVED: "Shipping documents received",
  HOLD_RAISED: "Put on hold",
  HOLD_CLEARED: "Hold lifted",
  CANCELLED: "Order cancelled",
};

/** Area 2 words a finished step this way (domain/sales-flow.ts has the labels). */
const STEP_DONE = "Step done: ";
const PAYMENT_STEP = "Payment confirmed";
/** The labels that name a step and not what was done, or that spell it in another way. */
const STEP_WORDS: ReadonlyMap<string, string> = new Map([
  ["SPR approval", MOVE_WORDS.SPR_APPROVED],
  ["Pro forma invoice sent", MOVE_WORDS.PI_SENT],
  ["Shipping documents", MOVE_WORDS.SHIPPING_DOCUMENTS_RECEIVED],
]);

const SYSTEM = "OrderPilot";

/**
 * What happened to an order and who did it, oldest first: a sample's own story
 * up to where it was drawn, then every move that the state machine recorded. A
 * figure comes only from the flow, which is masked for the role that asks.
 */
export function historyOf({
  flow,
  before,
  moves,
}: OrderRecord): readonly PackEvent[] {
  const { confirmations } = flow.payment;
  // An order that was entered here begins with its first move.
  const story = moves.some(({ type }) => type === "ORDER_STARTED")
    ? []
    : storyOf(before, confirmations.length > 0);
  const events = [
    ...story,
    ...moves
      // Said below, with its figures. One that was taken back since is not.
      .filter((move) => !isStanding(move, confirmations))
      .map((move) => ({
        at: move.at,
        what: moveInWords(move, flow),
        by: move.person ?? SYSTEM,
      })),
    ...confirmations.map(paymentInWords),
    ...reissuesOf(flow),
  ];
  // A stable sort: what happened at one moment stays in the order above.
  return events.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Its open tasks and its reminders are not history. */
function storyOf(
  before: readonly OrderTimelineEvent[],
  paid: boolean,
): PackEvent[] {
  return before.flatMap(({ kind, at, actor, summary }) => {
    if (kind !== "order.received" && kind !== "step.completed") return [];
    const step = summary.startsWith(STEP_DONE)
      ? summary.slice(STEP_DONE.length)
      : summary;
    if (step === PAYMENT_STEP && paid) return [];
    return [
      {
        at: new Date(at),
        what: STEP_WORDS.get(step) ?? step,
        by: actor.name,
      },
    ];
  });
}

function moveInWords(
  { type, reason, data }: RecordedMove,
  { pi }: OrderFlow,
): string {
  const words = MOVE_WORDS[type];
  if (reason !== null) return `${words}: ${reason}`;
  switch (type) {
    case "STOCK_CHECKED":
      return data.stockCoversOrder === "true"
        ? `${words}: it covers the order`
        : `${words}: it does not cover the order`;
    case "PO_REVISED":
      return `${words}: version ${data.poVersionNo ?? "unknown"}`;
    case "PI_SENT":
      return pi ? `Proforma invoice ${pi.recordNo} sent` : words;
    default:
      return words;
  }
}

function isStanding(
  { type, at }: RecordedMove,
  confirmations: readonly Payment[],
): boolean {
  return (
    type === "PAYMENT_CONFIRMED" &&
    confirmations.some(
      ({ confirmedAt }) => new Date(confirmedAt).getTime() === at.getTime(),
    )
  );
}

function paymentInWords(paid: Payment): PackEvent {
  const { amount, reference, currencyCode, paidOn } = paid;
  return {
    at: new Date(paid.confirmedAt),
    what: `${PAYMENT_WORDS[paid.paymentType]} confirmed: ${amountInWords(currencyCode, amount)}, paid on ${dayInWords(paidOn)}, ${
      reference.value === null
        ? "reference hidden"
        : `reference ${reference.value}`
    }`,
    by: paid.confirmedBy,
  };
}

/** A proforma invoice that was reversed goes out again at once, with the next number of its issues. */
function reissuesOf({ pi }: OrderFlow): PackEvent[] {
  if (!pi) return [];
  return pi.reversals.map(({ issue, reason, at, by }) => ({
    at: new Date(at),
    what: `Proforma invoice ${pi.recordNo}, issue ${String(issue)}, reversed and sent again as issue ${String(issue + 1)}: ${reason}`,
    by,
  }));
}
