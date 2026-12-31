import {
  ROLE_LABELS,
  compareDecimal,
  subtractDecimal,
  type UnmaskedOrderFlow,
  type OrderPi,
  type OrderStep,
  type OrderTimelineEvent,
  type PaymentRecord,
} from "@orderpilot/shared";
import { finishingMoves } from "./domain/finishing-moves.js";
import { gateTotal } from "./domain/payment-gate.js";
import type { RecordedMove } from "./domain/recorded-move.js";
import { stepLabel } from "./domain/sales-flow.js";
import { mockId } from "./mock/fixtures.js";
import type { OrderStatusView } from "./order-workflow.service.js";

/** How a payment type reads at the start of a sentence, as the sample flow words it. */
const PAYMENT_WORDS: Record<PaymentRecord["paymentType"], string> = {
  prepayment: "Prepayment",
  deposit: "Deposit",
  balance: "Balance",
  "full-payment": "Full payment",
};

/** The step that says what the payments say, and not how far the goods have come. */
const PAYMENT_STEP = "payment-confirmed";

type TimelineActor = OrderTimelineEvent["actor"];

const SYSTEM: TimelineActor = { kind: "system", name: "OrderPilot" };

/** The words of a finished step's line, as a sample's own story has them. */
const doneLine = (step: OrderStep) => `Step done: ${stepLabel(step.key)}`;

/** Who made a move, as the timeline names them. The system acted where nobody is on record. */
function actorOf(move: RecordedMove | undefined): TimelineActor {
  return move?.person ? { kind: "user", name: move.person } : SYSTEM;
}

/**
 * An order's flow once the state machine runs it: the step it waits on, and
 * whose move takes it on, come from the machine, so the order's page, the task
 * lists and the tracker give one answer to "who has it" (#290). A short order
 * waits on the product manager to raise its SPR, not on the approvers. Payments
 * the machine counted are added to the sample's own, and the timeline says
 * what changed since the sample was drawn. Each step finished since carries the
 * moment of the move that finished it, and its line the person too (#803).
 */
export function runningFlowOf(
  sample: UnmaskedOrderFlow,
  view: OrderStatusView,
  /** What the machine recorded of the order, oldest first. */
  moves: readonly RecordedMove[],
  payments: readonly PaymentRecord[],
  /** The prepayment the machine's gate waits for, or null when none is due. */
  prepaymentDue: string | null,
  /** The PI once it has been sent, without whether it may be reissued. */
  pi: Omit<OrderPi, "reissuable"> | null = null,
): UnmaskedOrderFlow {
  const since = view.since.toISOString();
  const cancelled = view.status === "Cancelled" ? view.cancelled : undefined;
  // A cancelled order waits on nothing, yet only the steps before where it stopped were done.
  const reached = cancelled ? cancelled.atStep : view.currentStep;
  const found =
    reached === null
      ? -1
      : sample.steps.findIndex((step) => step.key === reached);
  const currentIndex = found === -1 ? sample.steps.length : found;
  const finishedBy = finishingMoves(moves);
  const confirmations = [...sample.payment.confirmations, ...payments];
  const steps = sample.steps.map((step, index): OrderStep => {
    if (index < currentIndex) {
      return passed(step, {
        move: finishedBy.get(step.key),
        paidAt: confirmations.at(-1)?.confirmedAt,
        since,
        cancelled: cancelled !== undefined,
      });
    }
    if (cancelled) {
      return { ...step, state: "skipped", completedAt: null, overdue: false };
    }
    if (index === currentIndex) {
      return {
        ...step,
        state: "current",
        ownerRole: view.ownerRole ?? step.ownerRole,
        completedAt: null,
      };
    }
    return { ...step, state: "upcoming", completedAt: null, overdue: false };
  });
  const current = cancelled ? undefined : steps[currentIndex];

  return {
    ...sample,
    steps,
    payment: {
      ...sample.payment,
      amountDue: stillDue(view, prepaymentDue, payments),
      confirmations,
    },
    timeline: timelineOf(sample, steps, current, moves, payments, since),
    // Reverse and reissue only while the order waits for a payment none has been confirmed against.
    pi: pi
      ? {
          ...pi,
          reissuable:
            view.status === "AwaitingPayment" && payments.length === 0,
        }
      : null,
    cancelled: cancelled ? { reason: cancelled.reason, at: since } : null,
  };
}

/**
 * A step that the order has gone past, dated by the move that finished it.
 * Without one it stays as the sample or the order's start has it. Two kinds may
 * have been gone past without being done: the approval that only some orders
 * need, and the payment on credit terms, where the goods go first and the step
 * waits for the money, as on a sample.
 */
function passed(
  step: OrderStep,
  on: {
    readonly move: RecordedMove | undefined;
    readonly paidAt: string | undefined;
    readonly since: string;
    readonly cancelled: boolean;
  },
): OrderStep {
  const done = (completedAt: string): OrderStep => ({
    ...step,
    state: "done",
    completedAt,
    overdue: false,
  });
  const open = (state: "skipped" | "upcoming"): OrderStep => ({
    ...step,
    state,
    completedAt: null,
    overdue: false,
  });
  if (on.move) return done(on.move.at.toISOString());
  if (step.state === "done") return step;
  if (step.optional) return open("skipped");
  if (step.key === PAYMENT_STEP) {
    if (on.paidAt) return done(on.paidAt);
    return open(on.cancelled ? "skipped" : "upcoming");
  }
  // Every move is on record, so this is a row that somebody wrote by hand: the last change is all that is known.
  return done(on.since);
}

/** What is left of the prepayment while the order waits for it: the due, less what the gate has counted. */
function stillDue(
  view: OrderStatusView,
  prepaymentDue: string | null,
  payments: readonly PaymentRecord[],
): string | null {
  if (view.status !== "AwaitingPayment" || prepaymentDue === null) return null;
  const left = subtractDecimal(prepaymentDue, gateTotal(payments));
  return compareDecimal(left, "0") > 0 ? left : null;
}

/**
 * The sample's history up to where it was drawn, without its tasks and
 * reminders, which only the current step has, and without the line of a step
 * that was opened or done again since; then each step finished since, each
 * payment the machine counted, and the task the order waits on now. An order
 * that was entered here has no history before its first move, so its own lines
 * are what the person did who submitted it.
 */
function timelineOf(
  sample: UnmaskedOrderFlow,
  steps: readonly OrderStep[],
  current: OrderStep | undefined,
  moves: readonly RecordedMove[],
  payments: readonly PaymentRecord[],
  since: string,
): OrderTimelineEvent[] {
  const base = 990_000 + Number(sample.order.no.replace(/\D/g, "")) * 100;
  let n = 0;
  const started = moves.find(({ type }) => type === "ORDER_STARTED");
  const finishedBy = finishingMoves(moves);
  const outdated = new Set(
    steps
      .filter(({ key, state }) => state !== "done" || finishedBy.has(key))
      .map(doneLine),
  );
  const kept = sample.timeline
    .filter(
      ({ kind, summary }) =>
        kind !== "task.created" &&
        kind !== "reminder.sent" &&
        !outdated.has(summary),
    )
    .map((event) => (started ? { ...event, actor: actorOf(started) } : event));
  const finished = steps.flatMap((step, index) => {
    const move = finishedBy.get(step.key);
    const isNew =
      step.state === "done" &&
      (move !== undefined || sample.steps[index]?.state !== "done");
    // A payment has a line of its own, with its type.
    if (!isNew || step.key === PAYMENT_STEP) return [];
    return [
      {
        id: mockId(base + n++),
        at: step.completedAt ?? since,
        kind: "step.completed" as const,
        actor: actorOf(move),
        summary: doneLine(step),
      },
    ];
  });
  const paid = payments.map((payment) => ({
    id: payment.id,
    at: payment.confirmedAt,
    kind: "payment.confirmed" as const,
    actor: { kind: "user" as const, name: payment.confirmedBy },
    // No figure here: this line reaches every role, and the amount is a masked field (#275).
    summary: `${PAYMENT_WORDS[payment.paymentType]} confirmed`,
  }));
  const waiting = current
    ? [
        {
          id: mockId(base + n++),
          at: since,
          kind: "task.created" as const,
          actor: SYSTEM,
          summary: `Task for ${ROLE_LABELS[current.ownerRole]}: ${stepLabel(current.key)}`,
        },
      ]
    : [];
  return [...kept, ...finished, ...paid, ...waiting].sort((a, b) =>
    a.at.localeCompare(b.at),
  );
}
