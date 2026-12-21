import type {
  OrderStep,
  OrderTimelineEvent,
  UnmaskedOrderFlow,
} from "@orderpilot/shared";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import { STARTER_SALES_STEPS, stepLabel } from "./domain/sales-flow.js";
import { mockId } from "./mock/fixtures.js";

/**
 * The steps a typed order has finished when its workflow starts: the person
 * who submitted it typed every field, so nobody reviews them (prompt 019,
 * decision 2).
 */
const DONE_AT_START: ReadonlySet<string> = new Set([
  "po-received",
  "fields-confirmed",
]);

/**
 * A stored order's flow before the state machine's view is laid over it, the
 * part a sample's flow takes from the synthetic data. `runningFlowOf` then
 * marks the steps the machine has passed, so this holds only what the order's
 * own facts say:
 *
 * - The first two steps are done when the workflow started, which is when the
 *   order was submitted.
 * - SPR approval is skipped. A stored order has no suggested SPR, so a short
 *   one is held for a revised PO instead (ADR 0049). `runningFlowOf` shows it
 *   as upcoming until the order passes it, as it does for a sample.
 * - It has no documents: an order typed in here has no PO file (ADR 0073,
 *   decision 10). No payment is counted yet; the machine's are added later.
 * - Steps carry no due date. The open task has one, and the task lists show it.
 */
export function storedFlowOf(
  facts: OrderFacts,
  customerName: string,
  startedAt: Date,
): UnmaskedOrderFlow {
  const started = startedAt.toISOString();
  const steps = STARTER_SALES_STEPS.map((step): OrderStep => {
    const done = DONE_AT_START.has(step.key);
    return {
      key: step.key,
      ownerRole: step.ownerRole,
      state: done ? "done" : step.optional ? "skipped" : "upcoming",
      optional: step.optional,
      dueAt: null,
      completedAt: done ? started : null,
      overdue: false,
    };
  });
  return {
    order: {
      no: facts.orderNo,
      sellToCustomerNo: facts.customerNo,
      customerName,
      externalDocumentNo: facts.externalDocumentNo,
      orderDate: facts.orderDate,
    },
    steps,
    timeline: timelineOf(facts, started),
    payment: {
      prepaymentPercent: facts.prepaymentPercent,
      amountDue: null,
      confirmations: [],
    },
    documents: [],
  };
}

/**
 * The order's entry and its typed fields, both at the submit. The ids are
 * made from the order's number, as the sample timelines' are, in a range of
 * their own so they never meet the ids `runningFlowOf` adds.
 */
function timelineOf(facts: OrderFacts, started: string): OrderTimelineEvent[] {
  const base = 500_000 + Number(facts.orderNo.replace(/\D/g, "")) * 100;
  const system = { kind: "system" as const, name: "OrderPilot" };
  return [
    {
      id: mockId(base),
      at: started,
      kind: "order.received",
      actor: system,
      summary: `PO ${facts.externalDocumentNo} entered for ${facts.orderNo}`,
    },
    {
      id: mockId(base + 1),
      at: started,
      kind: "step.completed",
      actor: system,
      summary: `Step done: ${stepLabel("fields-confirmed")}`,
    },
  ];
}
