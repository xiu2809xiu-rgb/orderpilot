import { Inject, Injectable } from "@nestjs/common";
import type { OrderStockCheck } from "@orderpilot/shared";
import { StockLookup } from "../master-data/stock-lookup.js";
import {
  ORDER_DIRECTORY,
  type OrderDirectory,
} from "../orders/domain/order-directory.js";
import {
  heldOnlyForStock,
  type OrderSnapshot,
} from "./domain/order-state-machine.js";
import { OrderWorkflowService } from "./order-workflow.service.js";

/**
 * True while the stock check is open (Confirmed) or its answer still decides
 * what happens: before the PI goes (StockChecked), or while the short-stock
 * hold keeps the order. Once the order moves on, the steps tell the rest.
 */
export function stockCheckStands(state: OrderSnapshot): boolean {
  return (
    state.status === "Confirmed" ||
    state.status === "StockChecked" ||
    (state.status === "OnHold" && state.holds.includes("stock"))
  );
}

/**
 * What the steps page shows the product manager at the stock check: each
 * line's item and quantity beside the item's available stock, so they judge
 * from the figures and not from memory. The machine says where the order is;
 * area 1's directory gives the lines and its stock lookup the stock. It reads
 * no price.
 */
@Injectable()
export class StockCheckReader {
  constructor(
    @Inject(OrderWorkflowService)
    private readonly workflow: OrderWorkflowService,
    @Inject(ORDER_DIRECTORY) private readonly directory: OrderDirectory,
    @Inject(StockLookup) private readonly stock: StockLookup,
  ) {}

  /** The check on this order, or null when the machine does not run it or it has moved on. */
  async of(orderNo: string): Promise<OrderStockCheck | null> {
    const state = await this.workflow.snapshotOf(orderNo);
    if (!state || !stockCheckStands(state)) return null;
    const facts = await this.directory.find(orderNo);
    if (!facts) return null;
    const available = await this.stock.availableStockOf(
      facts.lines.map((line) => line.itemNo),
    );
    return {
      stockCoversOrder: state.stockCoversOrder,
      lines: facts.lines.map((line) => ({
        lineNo: line.lineNo,
        itemNo: line.itemNo,
        description: line.description,
        quantity: line.quantity,
        availableStock: available.get(line.itemNo) ?? null,
      })),
      // A hold of another source is not Support's to end by cancelling (#251, point 5).
      cancellable: heldOnlyForStock(state),
    };
  }
}
