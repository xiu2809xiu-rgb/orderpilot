import { Inject, Injectable } from "@nestjs/common";
import type { Role, SprQuery, SprRow } from "@orderpilot/shared";
import { found } from "../master-data/domain/search.js";
import { ItemLookup } from "../master-data/item-lookup.js";
import { VendorLookup } from "../master-data/vendor-lookup.js";
import { SprDirectory } from "./directory/spr-directory.js";
import { passes, sprRowOf, sprSearchFields } from "./domain/spr-row.js";
import { sortSprs } from "./domain/spr-sorter.js";

export interface SprPage {
  readonly items: readonly SprRow[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  /** How many samples match the same filters, whether the page asked for them or not. */
  readonly samples: number;
}

/**
 * The SPR list: every SPR, where it stands, who holds it and since when. It
 * only reads. Raising, deciding and ordering stay with area 2's workflow.
 */
@Injectable()
export class SprsService {
  constructor(
    @Inject(SprDirectory) private readonly directory: SprDirectory,
    @Inject(ItemLookup) private readonly items: ItemLookup,
    @Inject(VendorLookup) private readonly vendors: VendorLookup,
  ) {}

  async list(query: SprQuery, role: Role): Promise<SprPage> {
    const rows = (await this.rowsFor(role)).filter((row) => passes(row, query));
    const matching = found(rows, query.search, sprSearchFields);
    const asked = matching.filter(
      ({ source }) => !query.source || source === query.source,
    );
    const start = (query.page - 1) * query.pageSize;
    return {
      items: sortSprs(asked, query).slice(start, start + query.pageSize),
      page: query.page,
      pageSize: query.pageSize,
      total: asked.length,
      samples: matching.filter(({ source }) => source === "sample").length,
    };
  }

  private async rowsFor(role: Role): Promise<readonly SprRow[]> {
    const sprs = await this.directory.list();
    const [items, vendors] = await Promise.all([
      this.items.wordsOf(sprs.map(({ itemNo }) => itemNo)),
      this.vendors.namesOf(sprs.map(({ vendorNo }) => vendorNo)),
    ]);
    return sprs.map((facts) => sprRowOf(facts, { items, vendors }, role));
  }
}
