import { Inject, Injectable } from "@nestjs/common";
import type { Role } from "@orderpilot/shared";
import { compareDecimal, subtractDecimal } from "@orderpilot/shared";
import { NotFoundError } from "../../common/domain-error.js";
import { OrdersService } from "../orders/orders.service.js";
import { WorkflowOrderStatusReader } from "../workflows/workflow-order-status-reader.js";
import type { DraftSourceOrder } from "./domain/draft-order.js";

/**
 * Reads an order for a draft, as the signed-in person would read it on the
 * order page: through the same service, so an order that person cannot open
 * answers 404 here too, and a stored order and a sample both work (ADR 0104).
 * Today no role is narrowed on orders, so "can open" is "holds orders.read and
 * the order exists"; when a role is narrowed, this is the one place to change.
 *
 * What it hands on is reduced to what a draft may use: the prices and totals
 * the order service masks by role are dropped here, so nothing past this class
 * ever holds one.
 */
@Injectable()
export class DraftOrderReader {
  constructor(
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(WorkflowOrderStatusReader)
    private readonly workflow: WorkflowOrderStatusReader,
  ) {}

  /** Throws NotFoundError (404) for an order the person cannot open. */
  async read(orderNo: string, role: Role): Promise<DraftSourceOrder> {
    const order = await this.orders.one(orderNo, role);
    const held = await this.workflow.statusOf(orderNo);
    return {
      orderNo: order.orderNo,
      customerNo: order.customerNo,
      customerName: order.customerName,
      customerPoReference: order.externalDocumentNo,
      orderDate: order.orderDate,
      shipmentDate: order.shipmentDate,
      status: held?.status.label ?? order.workflowStatus,
      heldBy: held?.ownerRole ?? null,
      lines: order.lines.map((line) => ({
        itemNo: line.itemNo,
        description: line.description,
        quantity: line.quantity,
        availableQuantity:
          line.shortBy === null
            ? null
            : this.floorAtZero(subtractDecimal(line.quantity, line.shortBy)),
      })),
    };
  }

  /** Whether the person can open the order: the same read, asked as a yes or no. */
  async canOpen(orderNo: string, role: Role): Promise<boolean> {
    try {
      await this.orders.one(orderNo, role);
      return true;
    } catch (error) {
      if (error instanceof NotFoundError) return false;
      throw error;
    }
  }

  private floorAtZero(value: string): string {
    return compareDecimal(value, "0") < 0 ? "0" : value;
  }
}
