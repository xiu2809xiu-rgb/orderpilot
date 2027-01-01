import { Inject, Injectable, Logger } from "@nestjs/common";
import { singaporeDate, type StockCoverFacts } from "@orderpilot/shared";
import { Clock } from "../../common/clock.js";
import {
  MASTER_DATA_READER,
  type MasterDataItem,
  type MasterDataItemSales,
  type MasterDataReader,
} from "./domain/master-data-reader.js";
import { StockCover, lastFullMonths } from "./domain/stock-cover.js";

type StockOnHand = Pick<MasterDataItem, "no" | "inventory">;

/**
 * How fast an item sells and how long its stock lasts, for whoever has to say
 * it: the list of items and an item's page, and area 2 for an SPR once it asks
 * (#251). It is the one place that works it out, so no two of them can differ.
 * It holds no price and no cost, so nothing in it depends on a role.
 */
@Injectable()
export class StockCoverLookup {
  private readonly logger = new Logger(StockCoverLookup.name);

  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /**
   * By item number, with the stock as it is now. It reads the items as the list
   * does, so that the two can never differ. An item that does not exist is absent.
   */
  async coverOf(
    itemNos: readonly string[],
  ): Promise<ReadonlyMap<string, StockCoverFacts>> {
    const asked = new Set(itemNos);
    const [items, coverOf] = await Promise.all([
      this.reader.items(),
      this.forItems([...asked]),
    ]);
    return new Map(
      items
        .filter(({ no }) => asked.has(no))
        .map((item) => [item.no, coverOf(item).facts()]),
    );
  }

  /**
   * The same for whoever reads the items too, so that a page shows one moment
   * of their stock. Ask the answer for each item. When the sales cannot be read
   * each item says so, unless the caller `mustKnow` them: then this fails.
   */
  async forItems(
    itemNos: readonly string[],
    { mustKnow = false } = {},
  ): Promise<(item: StockOnHand) => StockCover> {
    const today = singaporeDate(this.clock.now());
    const months = lastFullMonths(today);
    const sales = await this.salesOf(itemNos, months, mustKnow);
    return ({ no, inventory }) =>
      new StockCover(inventory, sales.get(no) ?? null, today);
  }

  /**
   * Without the sales the rest of an item is still worth showing, so a failure
   * ends here: each item then says that they could not be read.
   */
  private async salesOf(
    itemNos: readonly string[],
    months: readonly string[],
    mustKnow: boolean,
  ): Promise<ReadonlyMap<string, MasterDataItemSales>> {
    try {
      const sales = await this.reader.itemSales(itemNos, months);
      return new Map(sales.map((item) => [item.itemNo, item]));
    } catch (error) {
      if (mustKnow) throw error;
      this.logger.warn(
        { err: error },
        "What the items sold could not be read, so no page says how long stock lasts",
      );
      return new Map();
    }
  }
}
