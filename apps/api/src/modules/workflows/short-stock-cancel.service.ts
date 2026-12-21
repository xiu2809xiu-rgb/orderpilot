import { Inject, Injectable } from "@nestjs/common";
import type { OrderCancelResult } from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import { AuditService } from "../../audit/audit.service.js";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import type { RequestInfo } from "../governance/authorisation.service.js";
import { actorOf } from "./actor-of.js";
import { heldOnlyForStock } from "./domain/order-state-machine.js";
import { OrderWorkflowService } from "./order-workflow.service.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

/** What the cancel answers; the words name no figure, since any role may be refused. */
export const ORDER_CANCELLED_MESSAGE = "Cancelled.";
const NOT_HELD_FOR_STOCK =
  "Only an order held for short stock alone can be cancelled here.";

/**
 * Support's cancel of an order held for short stock, when the customer will
 * not revise the PO (#251, point 5). Only that hold: a general cancel is
 * P-50's. The machine says who may cancel and keeps where the order stopped
 * and why; its open tasks are cancelled in the same commit. It cannot be
 * undone here, so the screen asks first.
 */
@Injectable()
export class ShortStockCancelService {
  constructor(
    @Inject(OrderWorkflowService)
    private readonly workflow: OrderWorkflowService,
    @Inject(WorkflowTaskRepository)
    private readonly tasks: WorkflowTaskRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async cancel(
    orderNo: string,
    reason: string,
    auth: AuthContext,
    info: RequestInfo,
    now: Date = new Date(),
  ): Promise<OrderCancelResult> {
    const state = await this.workflow.snapshotOf(orderNo);
    // A sample answers here like an unknown order: the machine does not run it.
    if (!state) throw new NotFoundError(`Order ${orderNo}'s workflow`);
    const actor = actorOf(auth);
    // Role first, as in the machine: whoever may not cancel learns nothing of the hold.
    if (!heldOnlyForStock(state) && this.workflow.mayMake("CANCELLED", actor)) {
      throw await this.refused(orderNo, auth, info);
    }
    // The machine refuses anyone but Support, and audits it.
    await this.workflow.apply(
      orderNo,
      { type: "CANCELLED", reason },
      actor,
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

  /** Audits the refusal, outside any transaction, and hands back the error to throw. */
  private async refused(
    orderNo: string,
    auth: AuthContext,
    info: RequestInfo,
  ): Promise<ConflictError> {
    const error = new ConflictError(NOT_HELD_FOR_STOCK);
    await this.audit.record({
      actor: { kind: "user", userId: auth.user.id, role: auth.user.role },
      action: "workflow.transition.refused",
      entityType: "Order",
      entityId: orderNo,
      summary: `${auth.user.displayName} was refused CANCELLED on ${orderNo}`,
      changes: {
        event: "CANCELLED",
        code: error.code,
        reason: error.message,
      },
      ip: info.ip,
      traceId: info.traceId,
    });
    return error;
  }
}
