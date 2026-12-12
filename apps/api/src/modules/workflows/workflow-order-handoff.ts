import { Inject, Injectable } from "@nestjs/common";
import { isDecimalString, type OrderStatus } from "@orderpilot/shared";
import { ConflictError } from "../../common/domain-error.js";
import {
  OrderHandoff,
  type HandoffAnswer,
  type OrderSubmitted,
  type PoVersionConfirmed,
} from "../orders/domain/order-handoff.js";
import type { OrderActor } from "./domain/order-state-machine.js";
import { prepaymentDueOf } from "./domain/payment-gate.js";
import { OrderWorkflowService } from "./order-workflow.service.js";
import { StockCheckService } from "./stock-check.service.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

const NONE: HandoffAnswer = { effect: "none" };
const APPLIED: HandoffAnswer = { effect: "applied" };

/**
 * Area 1 reports the order; the person who submitted or confirmed is kept in
 * area 1's own audit row and, for a start, as the person who raised the order.
 */
const HANDOFF: OrderActor = { kind: "system", name: "order handoff" };

/** Statuses after the PI went out, which a new PO version may no longer change. */
const AFTER_THE_PI: readonly OrderStatus[] = [
  "AwaitingPayment",
  "Paid",
  "Packing",
  "Invoiced",
  "Released",
  "AwaitingShippingDocuments",
];

/** The steps a revised PO undoes, whose open tasks close before the stock check opens again. */
const BEFORE_THE_PI = [
  "CHECK_STOCK",
  "REQUEST_PO_REVISION",
  "RAISE_SPR",
  "APPROVE_SPR",
  "PLACE_VENDOR_PO",
  "SEND_PI",
] as const;

/**
 * Area 2's side of `OrderHandoff` (ADR 0072). A submitted order starts its
 * workflow with its fields confirmed, waiting on the product manager's stock
 * check. A confirmed PO version sends the order back to that check with its new
 * figures, while its PI has not gone; it also answers the short-stock hold
 * (#251, points 4 and 5).
 *
 * Each call runs inside area 1's transaction, so it asks no policy (which
 * throws inside one), and a refusal is a `DomainError` whose words hold no
 * price, total or bank detail.
 */
@Injectable()
export class WorkflowOrderHandoff extends OrderHandoff {
  constructor(
    @Inject(OrderWorkflowService)
    private readonly workflow: OrderWorkflowService,
    @Inject(StockCheckService) private readonly stockChecks: StockCheckService,
    @Inject(WorkflowTaskRepository)
    private readonly tasks: WorkflowTaskRepository,
  ) {
    super();
  }

  async submitted(fact: OrderSubmitted): Promise<HandoffAnswer> {
    // Read first: inside area 1's transaction a second start would hit the
    // unique key, and Postgres would abort the whole transaction.
    if (await this.workflow.hasWorkflow(fact.orderNo)) {
      if (await this.workflow.snapshotOf(fact.orderNo)) return NONE;
      throw new ConflictError(
        "A sample order already uses this order number, so its workflow cannot start.",
      );
    }
    await this.workflow.start(
      fact.orderNo,
      {
        prepaymentDue: dueOf(fact.total, fact.prepaymentPercent),
        total: fact.total,
        fieldsConfirmed: true,
        raisedByUserId: fact.submittedBy.userId,
        poVersionNo: fact.poVersionNo,
      },
      HANDOFF,
      fact.request,
      fact.submittedAt,
    );
    await this.stockChecks.openCheck(fact.orderNo, fact.submittedAt);
    return APPLIED;
  }

  async poVersionConfirmed(fact: PoVersionConfirmed): Promise<HandoffAnswer> {
    const state = await this.workflow.snapshotOf(fact.orderNo);
    if (!state) return NONE;
    if ((state.poVersionNo ?? 1) === fact.poVersionNo) return NONE;
    const refusal = refusalOf(state.status, state.resumeTo, state.holds);
    if (refusal) throw new ConflictError(refusal);
    const now = fact.confirmedAt;
    const dueAt = await this.tasks.dueFor("CHECK_STOCK", now);
    await this.workflow.apply(
      fact.orderNo,
      {
        type: "PO_REVISED",
        poVersionNo: fact.poVersionNo,
        total: fact.total,
        prepaymentDue: dueOf(fact.total, fact.prepaymentPercent),
      },
      HANDOFF,
      fact.request,
      now,
      async () => {
        await this.tasks.closeIfOpen(fact.orderNo, BEFORE_THE_PI, now);
        await this.stockChecks.openCheck(fact.orderNo, now, dueAt);
      },
    );
    return APPLIED;
  }
}

/** The figures come from area 1's stored order; one that is not a number is refused, never guessed. */
function dueOf(total: string, prepaymentPercent: string): string | null {
  if (!isDecimalString(total) || !isDecimalString(prepaymentPercent)) {
    throw new ConflictError("The order's total or prepayment is not a number.");
  }
  return prepaymentDueOf(total, prepaymentPercent);
}

/** Why a new PO version cannot change the order now, in words for whoever confirmed it. */
function refusalOf(
  status: OrderStatus,
  resumeTo: OrderStatus | null,
  holds: readonly string[],
): string | null {
  const where = status === "OnHold" ? resumeTo : status;
  if (where === "Closed" || where === "Cancelled") {
    return "This order is finished, so a new PO version cannot change it.";
  }
  if (where !== null && AFTER_THE_PI.includes(where)) {
    return "The PI has gone out. Reverse and reissue it before confirming a new PO version.";
  }
  if (status === "OnHold" && !(holds.length === 1 && holds[0] === "stock")) {
    return "The order is on hold. Clear its hold before confirming a new PO version.";
  }
  return null;
}
