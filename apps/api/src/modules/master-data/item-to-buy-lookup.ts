import { Inject, Injectable } from "@nestjs/common";
import type { StockCoverFacts } from "@orderpilot/shared";
import { Clock } from "../../common/clock.js";
import {
  MASTER_DATA_READER,
  type MasterDataItem,
  type MasterDataReader,
} from "./domain/master-data-reader.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";

/** An item as somebody starts to buy it: its card, its stock and how fast it sells. */
export interface ItemToBuy extends Pick<
  MasterDataItem,
  | "no"
  | "description"
  // In plain form: whoever shows it masks it by role (ADR 0129).
  | "unitCost"
  | "inventory"
  | "qtyOnSalesOrder"
  | "qtyOnPurchOrder"
> {
  readonly cover: StockCoverFacts;
  readonly readAt: Date;
}

/**
 * What an SPR is raised from (P-60). The one caller keeps these figures with
 * the draft, so they are read here, on the server, and never taken from a form.
 * It gives one item at a time and names what it gives, because the reader
 * behind it also serves what no caller should see unmasked.
 */
@Injectable()
export class ItemToBuyLookup {
  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
    @Inject(StockCoverLookup) private readonly covers: StockCoverLookup,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Null when no item has this number. When only its sales cannot be read, its cover says so. */
  async find(itemNo: string): Promise<ItemToBuy | null> {
    // Before the reading, so that no figure is older than it says.
    const readAt = this.clock.now();
    const [items, coverOf] = await Promise.all([
      this.reader.items(),
      this.covers.forItems([itemNo]),
    ]);
    const item = items.find(({ no }) => no === itemNo);
    return item === undefined
      ? null
      : {
          no: item.no,
          description: item.description,
          unitCost: item.unitCost,
          inventory: item.inventory,
          qtyOnSalesOrder: item.qtyOnSalesOrder,
          qtyOnPurchOrder: item.qtyOnPurchOrder,
          cover: coverOf(item).facts(),
          readAt,
        };
  }
}
