import { Inject, Injectable } from "@nestjs/common";
import {
  TASK_RECORDED_MESSAGE,
  TASK_UNDONE_MESSAGE,
  type StockCheckResult,
} from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import { NotFoundError } from "../../common/domain-error.js";
import type { RequestInfo } from "../governance/authorisation.service.js";
import { actorOf } from "./actor-of.js";
import {
  ORDER_FLOW_RULES,
  type OrderActor,
  type OrderFlowRules,
} from "./domain/order-state-machine.js";
import { OrderWorkflowService } from "./order-workflow.service.js";
import { RAISE_SPR_TITLE } from "./spr-raise.service.js";
import { WorkflowReadModel } from "./workflow-read-model.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

/** The product manager's task on a submitted order. */
export const CHECK_STOCK_TITLE = "Check the stock";
/** Support's task while a short order is held. */
export const REQUEST_PO_REVISION_TITLE = "Ask the customer to revise the PO";
/** Support's PI task, worded as the sample data words it. */
export const SEND_PI_TITLE = "Check and send the PI";

/** The stock check raises the hold, not a person, so the hold reads as the check's. */
const STOCK_CHECK: OrderActor = { kind: "system", name: "stock check" };

const STOCK_HOLD_REASON =
  "The stock does not cover the order, so the customer is asked to revise the PO to the available quantity at the PO's price";

/** The tasks a stock check can open, which its undo closes again. */
const OPENED_BY_A_CHECK = [
  "SEND_PI",
  "RAISE_SPR",
  "REQUEST_PO_REVISION",
] as const;

type Next =
  | { readonly kind: "SEND_PI" }
  | { readonly kind: "RAISE_SPR"; readonly recordNo: string }
  | { readonly kind: "REQUEST_PO_REVISION" };

/**
 * The product manager's stock check on an order the state machine runs (#251,
 * point 4). The answer moves the order and opens the next team's task in one
 * commit: Support's PI when the stock covers the order; the product manager's
 * SPR for a sample that has a suggested one, as before; and otherwise the
 * short-stock hold, with Support asking the customer for a revised PO (ADR
 * 0049). Its undo takes the answer back while nothing has followed it.
 */
@Injectable()
export class StockCheckService {
  constructor(
    @Inject(OrderWorkflowService)
    private readonly workflow: OrderWorkflowService,
    @Inject(WorkflowTaskRepository)
    private readonly tasks: WorkflowTaskRepository,
    @Inject(WorkflowReadModel) private readonly model: WorkflowReadModel,
    @Inject(ORDER_FLOW_RULES) private readonly rules: OrderFlowRules,
  ) {}

  async check(
    orderNo: string,
    stockCoversOrder: boolean,
    auth: AuthContext,
    info: RequestInfo,
    now: Date = new Date(),
  ): Promise<StockCheckResult> {
    await this.requireRunning(orderNo);
    const next = await this.nextOf(orderNo, stockCoversOrder);
    const dueAt = await this.tasks.dueFor(next.kind, now);
    await this.workflow.apply(
      orderNo,
      { type: "STOCK_CHECKED", stockCoversOrder },
      actorOf(auth),
      info,
      now,
      async () => {
        await this.tasks.closeIfOpen(orderNo, ["CHECK_STOCK"], now);
        // Raised inside the same commit, so the order is never short and unheld.
        if (next.kind === "REQUEST_PO_REVISION") {
          await this.workflow.apply(
            orderNo,
            { type: "HOLD_RAISED", source: "stock", reason: STOCK_HOLD_REASON },
            STOCK_CHECK,
            info,
            now,
          );
        }
        await this.tasks.openTask({
          orderRef: orderNo,
          kind: next.kind,
          ...TASK_OF[next.kind],
          recordNo: next.kind === "RAISE_SPR" ? next.recordNo : null,
          now,
          dueAt,
        });
      },
    );
    return {
      applied: true,
      message: TASK_RECORDED_MESSAGE,
      orderNo,
      stockCoversOrder,
      next: next.kind,
    };
  }

  /** The answer back, and the hold it raised with it: the task it opened closes, and the check is open again. */
  async undo(
    orderNo: string,
    auth: AuthContext,
    info: RequestInfo,
    now: Date = new Date(),
  ): Promise<StockCheckResult> {
    await this.requireRunning(orderNo);
    const dueAt = await this.tasks.dueFor("CHECK_STOCK", now);
    await this.workflow.apply(
      orderNo,
      { type: "STOCK_CHECK_UNDONE" },
      actorOf(auth),
      info,
      now,
      async () => {
        await this.tasks.closeIfOpen(orderNo, OPENED_BY_A_CHECK, now);
        await this.openCheck(orderNo, now, dueAt);
      },
    );
    return {
      applied: true,
      message: TASK_UNDONE_MESSAGE,
      orderNo,
      stockCoversOrder: null,
      next: null,
    };
  }

  /** Opens the product manager's stock check, for a new order or a revised PO. */
  async openCheck(orderNo: string, now: Date, dueAt?: Date): Promise<void> {
    await this.tasks.openTask({
      orderRef: orderNo,
      kind: "CHECK_STOCK",
      ...TASK_OF.CHECK_STOCK,
      recordNo: null,
      now,
      dueAt: dueAt ?? (await this.tasks.dueFor("CHECK_STOCK", now)),
    });
  }

  private async nextOf(
    orderNo: string,
    stockCoversOrder: boolean,
  ): Promise<Next> {
    if (stockCoversOrder) return { kind: "SEND_PI" };
    // Only the samples have an SPR for one order; since ADR 0049 an SPR comes from stock on hand.
    const spr = await this.model.sprByOrder(orderNo);
    if (!spr) return { kind: "REQUEST_PO_REVISION" };
    return this.rules.sprRequiredOnShortfall
      ? { kind: "RAISE_SPR", recordNo: spr.ref.recordNo }
      : { kind: "SEND_PI" };
  }

  private async requireRunning(orderNo: string): Promise<void> {
    // A sample answers here like an unknown order: the machine does not run it.
    if (!(await this.workflow.snapshotOf(orderNo))) {
      throw new NotFoundError(`Order ${orderNo}'s workflow`);
    }
  }
}

const TASK_OF = {
  CHECK_STOCK: { title: CHECK_STOCK_TITLE, assigneeRole: "PRODUCT_MANAGER" },
  SEND_PI: { title: SEND_PI_TITLE, assigneeRole: "SUPPORT" },
  RAISE_SPR: { title: RAISE_SPR_TITLE, assigneeRole: "PRODUCT_MANAGER" },
  REQUEST_PO_REVISION: {
    title: REQUEST_PO_REVISION_TITLE,
    assigneeRole: "SUPPORT",
  },
} as const;
