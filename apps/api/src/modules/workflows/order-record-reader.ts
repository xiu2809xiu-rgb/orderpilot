import { Inject, Injectable } from "@nestjs/common";
import type { OrderFlow, OrderTimelineEvent, Role } from "@orderpilot/shared";
import type { RecordedMove } from "./domain/recorded-move.js";
import { OrderWorkflowRepository } from "./order-workflow.repository.js";
import { WorkflowReadModel } from "./workflow-read-model.js";
import { WorkflowsService } from "./workflows.service.js";

/** What is on record of one order. */
export interface OrderRecord {
  /** Where it stands, its payments and its PI, masked for the role that asks. */
  readonly flow: OrderFlow;
  /**
   * What happened before the state machine ran the order: a sample's own story.
   * `flow.timeline` goes on from there with the steps that stand, which is
   * enough to show a page. What was taken back, or held, is only in `moves`.
   */
  readonly before: readonly OrderTimelineEvent[];
  /** Every move since, each with its own moment and its own person. */
  readonly moves: readonly RecordedMove[];
}

/** Reads what is on record of an order, for the index of an audit pack (ADR 0131). */
@Injectable()
export class OrderRecordReader {
  constructor(
    @Inject(WorkflowsService) private readonly workflows: WorkflowsService,
    @Inject(WorkflowReadModel) private readonly model: WorkflowReadModel,
    @Inject(OrderWorkflowRepository)
    private readonly orders: OrderWorkflowRepository,
  ) {}

  /** Null for an order that no workflow runs. */
  async of(orderNo: string, viewer: Role): Promise<OrderRecord | null> {
    const drawn = await this.model.flowOf(orderNo);
    if (drawn === null) return null;
    return {
      flow: await this.workflows.flow(orderNo, viewer),
      before: drawn.timeline,
      moves: await this.orders.movesOf(orderNo),
    };
  }
}
