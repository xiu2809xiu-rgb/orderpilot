import type { OrderFlow } from "@orderpilot/shared";
import { amountInWords, dayInWords } from "./pack-words.js";

/** One line of an order's history, as the index prints it. */
export interface PackEvent {
  readonly at: Date;
  readonly what: string;
  readonly by: string | null;
}

const PAYMENT_WORDS: Readonly<
  Record<OrderFlow["payment"]["confirmations"][number]["paymentType"], string>
> = {
  prepayment: "Prepayment",
  deposit: "Deposit",
  balance: "Balance",
  "full-payment": "Full payment",
};

/** Area 2 words a finished step this way (domain/sales-flow.ts has the labels). */
const STEP_DONE = "Step done: ";
const PI_SENT = "Pro forma invoice sent";
const PAYMENT_CONFIRMED = "Payment confirmed";

/**
 * What happened to an order and who did it, from area 2's flow, oldest first.
 * The flow is masked for the role that asks, so a figure that is hidden there
 * is hidden here. Its open tasks and reminders are not history.
 */
export function historyOf(flow: OrderFlow): readonly PackEvent[] {
  const { pi = null, cancelled = null, payment } = flow;
  const events: PackEvent[] = [];
  for (const { kind, at, actor, summary } of flow.timeline) {
    if (kind !== "order.received" && kind !== "step.completed") continue;
    const what = summary.startsWith(STEP_DONE)
      ? summary.slice(STEP_DONE.length)
      : summary;
    // Said below, with the number of the PI and the figures of the payment.
    if (what === PI_SENT && pi !== null) continue;
    if (what === PAYMENT_CONFIRMED && payment.confirmations.length > 0) {
      continue;
    }
    events.push({ at: new Date(at), what, by: actor.name });
  }
  for (const paid of payment.confirmations) {
    const { amount, reference, currencyCode, paidOn } = paid;
    events.push({
      at: new Date(paid.confirmedAt),
      what: `${PAYMENT_WORDS[paid.paymentType]} confirmed: ${amountInWords(currencyCode, amount)}, paid on ${dayInWords(paidOn)}, ${
        reference.value === null
          ? "reference hidden"
          : `reference ${reference.value}`
      }`,
      by: paid.confirmedBy,
    });
  }
  if (pi !== null) {
    events.push({
      at: new Date(pi.sentAt),
      what: `Proforma invoice ${pi.recordNo} sent${pi.issue > 1 ? `, issue ${String(pi.issue)}` : ""}`,
      by: pi.sentBy,
    });
    for (const { issue, reason, at, by } of pi.reversals) {
      events.push({
        at: new Date(at),
        what: `Proforma invoice ${pi.recordNo}, issue ${String(issue)}, reversed: ${reason}`,
        by,
      });
    }
  }
  if (cancelled !== null) {
    events.push({
      at: new Date(cancelled.at),
      what: `Order cancelled: ${cancelled.reason}`,
      by: null,
    });
  }
  // A stable sort: what happened at one moment stays in the order above.
  return events.sort((a, b) => a.at.getTime() - b.at.getTime());
}
