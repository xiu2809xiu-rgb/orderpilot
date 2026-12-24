import { Inject, Injectable } from "@nestjs/common";
import {
  MASTER_DATA_READER,
  type MasterDataReader,
} from "./domain/master-data-reader.js";
import { StockPosition } from "./domain/stock-position.js";

/**
 * Available stock by item number, for whoever must judge an order against
 * it. It asks the reader, so P-20's connector answers it with Business Central's own
 * figures.
 */
@Injectable()
export class StockLookup {
  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
  ) {}

  async availableStockOf(
    itemNos: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    // Only the figures of these items are asked for: this is the order form's per-edit path.
    const levels = await this.reader.stockLevelsOf([...new Set(itemNos)]);
    return new Map(
      levels.map((level) => [
        level.itemNo,
        // Available stock reads only the item's own figures, so no orders are passed.
        new StockPosition(
          {
            no: level.itemNo,
            inventory: level.inventory,
            qtyOnSalesOrder: level.qtyOnSalesOrder,
            qtyOnPurchOrder: level.qtyOnPurchOrder,
          },
          [],
        ).availableStock,
      ]),
    );
  }
}
