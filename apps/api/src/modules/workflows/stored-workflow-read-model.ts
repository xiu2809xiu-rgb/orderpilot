import { Inject, Injectable } from "@nestjs/common";
import type {
  UnmaskedOrderFlow,
  UnmaskedWorkflowTask,
} from "@orderpilot/shared";
import { CustomerLookup } from "../master-data/customer-lookup.js";
import {
  ORDER_DIRECTORY,
  type OrderDirectory,
} from "../orders/domain/order-directory.js";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import { OrderWorkflowRepository } from "./order-workflow.repository.js";
import { storedFlowOf } from "./stored-flow.js";
import type { RoleTask } from "./workflow-task.repository.js";

/**
 * Area 2's answers for an order entered in OrderPilot: its flow for the steps
 * page and the order page, and what its tasks show on Home and My tasks. The
 * order's facts are area 1's, read through its directory; nothing here writes.
 * The samples stay with `MockWorkflowReadModel`, and
 * `CompositeWorkflowReadModel` sends each number to the right one.
 */
@Injectable()
export class StoredWorkflowReadModel {
  constructor(
    @Inject(ORDER_DIRECTORY) private readonly directory: OrderDirectory,
    @Inject(CustomerLookup) private readonly customers: CustomerLookup,
    @Inject(OrderWorkflowRepository)
    private readonly workflows: OrderWorkflowRepository,
  ) {}

  /**
   * Null unless the state machine runs the order. A draft, a void order and
   * one submitted before area 2 bound the handoff have no flow, so the order
   * page keeps saying no team holds them (ADR 0073, decision 10).
   */
  async flowOf(orderNo: string): Promise<UnmaskedOrderFlow | null> {
    const facts = await this.storedFacts(orderNo);
    if (!facts) return null;
    const startedAt = await this.workflows.runningSince(orderNo);
    if (!startedAt) return null;
    return storedFlowOf(facts, await this.nameOf(facts), startedAt);
  }

  /**
   * A task with the customer and the order's total beside it, as a sample's
   * task has, so the list can mask the amount for the person asking (#275).
   * A typed order has no priority of its own, so it is normal.
   */
  async describe(
    task: RoleTask,
    now: Date,
  ): Promise<UnmaskedWorkflowTask | null> {
    const facts = await this.storedFacts(task.orderRef);
    if (!facts) return null;
    return {
      id: task.id,
      kind: task.kind,
      title: task.title,
      assigneeRole: task.assigneeRole,
      orderNo: task.orderRef,
      ref: null,
      status: "OPEN",
      createdAt: task.createdAt.toISOString(),
      dueAt: task.dueAt.toISOString(),
      overdue: task.dueAt < now,
      customerNo: facts.customerNo,
      customerName: await this.nameOf(facts),
      amount: facts.total,
      currencyCode: facts.currencyCode,
      priority: "normal",
    };
  }

  private async storedFacts(orderNo: string): Promise<OrderFacts | null> {
    const facts = await this.directory.find(orderNo);
    return facts?.source === "stored" ? facts : null;
  }

  /** Master data's name by number, as the Orders page shows it; the number when it has none. */
  private async nameOf(facts: OrderFacts): Promise<string> {
    if (facts.customerName) return facts.customerName;
    const names = await this.customers.namesOf([facts.customerNo]);
    return names.get(facts.customerNo) ?? facts.customerNo;
  }
}
