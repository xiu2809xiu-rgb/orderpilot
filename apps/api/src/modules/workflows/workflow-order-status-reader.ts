import { Inject, Injectable } from "@nestjs/common";
import type { OrderStatus, PoRevisionState, Role } from "@orderpilot/shared";
import type {
  OrderStatusReader,
  ReportedOrderStatus,
} from "../checks/domain/order-status-reader.js";
import { goodsLeftOf, type GoodsLeft } from "./domain/order-state-machine.js";
import { poRevisionOf } from "./domain/po-revision.js";
import {
  OrderWorkflowService,
  type OrderStatusView,
} from "./order-workflow.service.js";

const STATUS_LABELS: Readonly<Record<OrderStatus, string>> = {
  Received: "PO received",
  Confirmed: "Fields confirmed",
  StockChecked: "Stock checked",
  AwaitingSpr: "Waiting for SPR approval",
  SprApproved: "SPR approved",
  AwaitingPayment: "Waiting for payment",
  Paid: "Paid",
  Packing: "Packing",
  Invoiced: "Invoiced",
  Released: "Released to the forwarder",
  AwaitingShippingDocuments: "Waiting for shipping documents",
  Closed: "Closed",
  OnHold: "On hold",
  Cancelled: "Cancelled",
};

/** Where an order stands, for a page of area 1 that shows it. */
export interface OrderStanding {
  /** Its state in the words of the Orders list. */
  readonly label: string;
  /** The team that holds it, or null once nothing is left to do on it. */
  readonly heldBy: Role | null;
  readonly goodsLeft: GoodsLeft;
  readonly poRevision: PoRevisionState;
}

function reportOf(view: OrderStatusView): ReportedOrderStatus {
  return {
    orderNo: view.orderRef,
    status: { code: view.status, label: STATUS_LABELS[view.status] },
    // A finished order waits on nobody. Support is who a question about it goes to.
    ownerRole: view.ownerRole ?? "SUPPORT",
    since: view.since.toISOString(),
    open: view.open,
  };
}

/**
 * Area 3's port for reading status, answered from the state machine. Area 3
 * binds it in place of its mock when it is ready. A seeded sample answers null,
 * because the machine never ran it, so the tracker needs a fallback until the
 * demo's orders run on the machine.
 */
@Injectable()
export class WorkflowOrderStatusReader implements OrderStatusReader {
  constructor(
    @Inject(OrderWorkflowService)
    private readonly workflow: OrderWorkflowService,
  ) {}

  async statusOf(orderNo: string): Promise<ReportedOrderStatus | null> {
    const view = await this.workflow.statusOf(orderNo);
    return view ? reportOf(view) : null;
  }

  async statusOfMany(
    orderNos: readonly string[],
  ): Promise<ReadonlyMap<string, ReportedOrderStatus>> {
    const views = await this.workflow.statusOfMany(orderNos);
    return new Map([...views].map(([no, view]) => [no, reportOf(view)]));
  }

  /**
   * Where these orders stand. One the machine never ran is left out, and asking
   * about none costs nothing.
   */
  async standingOf(
    orderNos: readonly string[],
  ): Promise<ReadonlyMap<string, OrderStanding>> {
    if (orderNos.length === 0) return new Map();
    const views = await this.workflow.statusOfMany(orderNos);
    return new Map(
      [...views].map(([no, view]) => {
        const { status, ownerRole, open } = reportOf(view);
        return [
          no,
          {
            label: status.label,
            // The report names a team to ask even for a cancelled or closed
            // order, but no team holds one.
            heldBy: open ? ownerRole : null,
            goodsLeft: goodsLeftOf(view),
            poRevision: poRevisionOf(view),
          },
        ];
      }),
    );
  }
}
