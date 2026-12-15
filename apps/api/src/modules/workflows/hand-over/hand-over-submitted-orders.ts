import type { INestApplicationContext } from "@nestjs/common";
import { roleSchema } from "@orderpilot/shared";
import { AuditEventRepository } from "../../../audit/audit-event.repository.js";
import { DomainError } from "../../../common/domain-error.js";
import { Database } from "../../../database/database.js";
import { UserRepository } from "../../../users/user.repository.js";
import {
  ORDER_DIRECTORY,
  type OrderDirectory,
} from "../../orders/domain/order-directory.js";
import type { OrderFacts } from "../../orders/domain/order-facts.js";
import {
  OrderHandoff,
  type HandoffRequest,
  type OrderSubmitted,
} from "../../orders/domain/order-handoff.js";
import { OrderWorkflowService } from "../order-workflow.service.js";

export interface HandOverCounts {
  /** Orders whose workflow this run started. */
  readonly started: number;
  /** Orders the handoff answered `none` for: something else started them during the run. */
  readonly none: number;
  /** Orders left without a workflow, each named in a line of its own. */
  readonly left: number;
}

/**
 * Starts the workflow of each stored order that was submitted before area 2
 * bound its handoff (ADR 0073, decision 14). It hands the submit over again,
 * with the person and the time the submit's own audit row names, so the sales
 * approval still knows who raised the order. An order without that row is left
 * and named: a guessed person could later approve their own order.
 *
 * Each order has its own transaction, so one refusal keeps none of the others
 * back, and a second run finds nothing left to start. The lines it logs hold
 * order numbers and reasons, never a customer or an amount.
 */
export async function handOverSubmittedOrders(
  app: INestApplicationContext,
  request: HandoffRequest,
  log: (line: string) => void = () => undefined,
): Promise<HandOverCounts> {
  const directory = app.get<OrderDirectory>(ORDER_DIRECTORY);
  const workflow = app.get(OrderWorkflowService);
  const handoff = app.get(OrderHandoff);
  const database = app.get(Database);

  const counts = { started: 0, none: 0, left: 0 };
  for (const order of await directory.list({ source: "stored" })) {
    if (order.captureState !== "submitted") continue;
    if (await workflow.snapshotOf(order.orderNo)) continue;

    const fact = await submitOf(app, order, request);
    if (!fact) {
      counts.left += 1;
      log(`${order.orderNo}: left, no audit row says who submitted it`);
      continue;
    }
    try {
      const { effect } = await database.transaction(() =>
        handoff.submitted(fact),
      );
      counts[effect === "applied" ? "started" : "none"] += 1;
      log(`${order.orderNo}: ${effect === "applied" ? "started" : "none"}`);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      counts.left += 1;
      log(`${order.orderNo}: left, ${error.message}`);
    }
  }
  return counts;
}

/** The submit as area 1 would have handed it over, or null when its audit row does not name a person. */
async function submitOf(
  app: INestApplicationContext,
  order: OrderFacts,
  request: HandoffRequest,
): Promise<OrderSubmitted | null> {
  const { items } = await app.get(AuditEventRepository).search(
    {
      entityType: "Order",
      entityId: order.orderNo,
      action: "order.submitted",
      actorKind: "user",
    },
    { page: 1, pageSize: 1 },
  );
  const event = items[0]?.event;
  if (event?.actor.kind !== "user") return null;
  const role = roleSchema.safeParse(event.actor.role);
  const person = await app.get(UserRepository).findById(event.actor.userId);
  if (!role.success || !person) return null;
  return {
    orderNo: order.orderNo,
    customerNo: order.customerNo,
    submittedBy: {
      userId: person.id,
      name: person.displayName,
      role: role.data,
    },
    submittedAt: new Date(event.occurredAt),
    total: order.total,
    prepaymentPercent: order.prepaymentPercent,
    // The version it holds now: a revised PO changed nothing in a missing workflow.
    poVersionNo: order.poVersionNo ?? 1,
    request,
  };
}
