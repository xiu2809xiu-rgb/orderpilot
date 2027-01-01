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
 * it: the list of items, an item's page, and area 2 for an SPR (#251). It is
 * the one place that works it out, so no two of them can differ. It holds no
 * price and no cost, so nothing in it depends on a role.
 */
@Injectable()
export class StockCoverLookup {
  private readonly logger = new Logger(StockCoverLookup.name);

  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** By item number, with the stock as it is now. An item without stock figures in the source is absent. */
  async coverOf(
    itemNos: readonly string[],
  ): Promise<ReadonlyMap<string, StockCoverFacts>> {
    const asked = [...new Set(itemNos)];
    const [levels, coverOf] = await Promise.all([
      this.reader.stockLevelsOf(asked),
      this.forItems(asked),
    ]);
    return new Map(
      levels.map(({ itemNo, inventory }) => [
        itemNo,
        coverOf({ no: itemNo, inventory }).facts(),
      ]),
    );
  }

  /**
   * The same for whoever reads the items too, so that a page shows one moment
   * of their stock. Ask the answer for each item.
   */
  async forItems(
    itemNos: readonly string[],
  ): Promise<(item: StockOnHand) => StockCover> {
    const today = singaporeDate(this.clock.now());
    const sales = await this.salesOf(itemNos, lastFullMonths(today));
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
  ): Promise<ReadonlyMap<string, MasterDataItemSales>> {
    try {
      const sales = await this.reader.itemSales(itemNos, months);
      return new Map(sales.map((item) => [item.itemNo, item]));
    } catch (error) {
      this.logger.warn(
        { err: error },
        "What the items sold could not be read, so no page says how long stock lasts",
      );
      return new Map();
    }
  }
}
