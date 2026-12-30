import { Inject, Injectable } from "@nestjs/common";
import type { Role, SalesOrderDetail } from "@orderpilot/shared";
import {
  compareDecimal,
  orderStatusSchema,
  singaporeDate,
  subtractDecimal,
} from "@orderpilot/shared";
import { NotFoundError } from "../../common/domain-error.js";
import {
  SYNTHETIC_SOURCE,
  type DatasetSource,
} from "../../common/synthetic-source.js";
import { OrdersService } from "../orders/orders.service.js";
import { WorkflowOrderStatusReader } from "../workflows/workflow-order-status-reader.js";
import {
  WORDS_WITHOUT_STATE,
  wordsOfOrder,
  wordsOfSample,
  type CustomerWords,
} from "./domain/customer-words.js";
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
 * ever holds one. The same goes for the labels our staff see: a customer is
 * told in words of their own where the order stands (#710).
 */
@Injectable()
export class DraftOrderReader {
  constructor(
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(WorkflowOrderStatusReader)
    private readonly workflow: WorkflowOrderStatusReader,
    @Inject(SYNTHETIC_SOURCE) private readonly samples: DatasetSource,
  ) {}

  /** Throws NotFoundError (404) for an order the person cannot open. */
  async read(orderNo: string, role: Role): Promise<DraftSourceOrder> {
    const order = await this.orders.one(orderNo, role);
    return {
      orderNo: order.orderNo,
      customerNo: order.customerNo,
      customerName: order.customerName,
      customerPoReference: order.externalDocumentNo,
      orderDate: order.orderDate,
      told: await this.toldOf(order),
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

  private async toldOf(order: SalesOrderDetail): Promise<CustomerWords> {
    const sample =
      order.source === "sample"
        ? this.samples().orders.find((one) => one.header.no === order.orderNo)
        : undefined;
    const dates = {
      expected: order.shipmentDate,
      // Nothing records the day the goods of an order entered here left yet, so
      // an update names none: the date on the order is the one it was entered with.
      shippedOn: sample?.milestones.shipped ?? null,
      today: singaporeDate(new Date()),
    };
    // The workflow first: it runs some of the samples as well, and a person may
    // have moved one on, for example by confirming its payment.
    const report = await this.workflow.statusOf(order.orderNo);
    const status = orderStatusSchema.safeParse(report?.status.code);
    if (report && status.success) {
      return wordsOfOrder(status.data, report.ownerRole, dates);
    }
    return sample
      ? wordsOfSample(sample.sampleScreenState, dates)
      : WORDS_WITHOUT_STATE;
  }

  private floorAtZero(value: string): string {
    return compareDecimal(value, "0") < 0 ? "0" : value;
  }
}
