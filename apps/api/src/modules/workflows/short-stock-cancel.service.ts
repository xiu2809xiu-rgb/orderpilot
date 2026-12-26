import { Inject, Injectable } from "@nestjs/common";
import type { OrderCancelResult } from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import type { RequestInfo } from "../governance/authorisation.service.js";
import { actorOf } from "./actor-of.js";
import { OrderWorkflowService } from "./order-workflow.service.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

/** What the cancel answers. */
export const ORDER_CANCELLED_MESSAGE = "Cancelled.";

/**
 * Support's cancel of an order held for short stock, when the customer will
 * not revise the PO (#251, point 5). Only that hold: a general cancel is
 * P-50's. Its open tasks are cancelled in the same commit. It cannot be undone
 * here, so the screen asks first.
 *
 * Every refusal is the transition's: the role first, then an unknown order, a
 * sample, and an order that hold does not keep, each audited but the unknown
 * one. The hold is judged on the read the version check protects, so an order
 * that has just left it cannot be cancelled.
 */
@Injectable()
export class ShortStockCancelService {
  constructor(
    @Inject(OrderWorkflowService)
    private readonly workflow: OrderWorkflowService,
    @Inject(WorkflowTaskRepository)
    private readonly tasks: WorkflowTaskRepository,
  ) {}

  async cancel(
    orderNo: string,
    reason: string,
    auth: AuthContext,
    info: RequestInfo,
    now: Date = new Date(),
  ): Promise<OrderCancelResult> {
    await this.workflow.apply(
      orderNo,
      { type: "CANCELLED", reason, onlyIfHeldFor: "stock" },
      actorOf(auth),
      info,
      now,
      () => this.tasks.cancelOpen(orderNo, now),
    );
    return {
      applied: true,
      message: ORDER_CANCELLED_MESSAGE,
      orderNo,
      status: "Cancelled",
    };
  }
}
