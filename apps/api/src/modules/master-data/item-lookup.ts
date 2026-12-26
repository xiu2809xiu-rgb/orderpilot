import { Inject, Injectable } from "@nestjs/common";
import {
  MASTER_DATA_READER,
  type MasterDataReader,
} from "./domain/master-data-reader.js";

/** What an order line starts from: the item's own words and its Unit Price. */
export interface ItemFacts {
  readonly description: string;
  readonly unitPrice: string;
}

/**
 * Items by Business Central number, for whoever writes an order line. Like the other
 * lookups it asks the reader, so P-20's connector answers with Business Central's own
 * cards. An item that is not there is simply absent from the answer.
 */
@Injectable()
export class ItemLookup {
  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
  ) {}

  async detailsOf(
    itemNos: readonly string[],
  ): Promise<ReadonlyMap<string, ItemFacts>> {
    const wanted = new Set(itemNos);
    // Cards only: a line's words and price need no stock.
    const items = await this.reader.itemCards();
    return new Map(
      items
        .filter((item) => wanted.has(item.no))
        .map((item) => [
          item.no,
          { description: item.description, unitPrice: item.unitPrice },
        ]),
    );
  }
}
