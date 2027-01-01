import { Inject, Injectable } from "@nestjs/common";
import type {
  Role,
  SprDraftDetail,
  SprQuery,
  SprRow,
} from "@orderpilot/shared";
import { NotFoundError } from "../../common/domain-error.js";
import { found } from "../master-data/domain/search.js";
import { ItemLookup } from "../master-data/item-lookup.js";
import { VendorLookup } from "../master-data/vendor-lookup.js";
import { SprDirectory } from "./directory/spr-directory.js";
import { sprDraftDetailOf } from "./domain/spr-draft-detail.js";
import type { SprFacts } from "./domain/spr-facts.js";
import {
  passes,
  sprRowOf,
  sprSearchFields,
  type SprNames,
} from "./domain/spr-row.js";
import { sortSprs } from "./domain/spr-sorter.js";
import { SprRepository } from "./spr.repository.js";

export interface SprPage {
  readonly items: readonly SprRow[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  /** How many samples match the same filters, whether the page asked for them or not. */
  readonly samples: number;
}

/**
 * The SPR list: every SPR, where it stands, who holds it and since when. And
 * one draft. It only reads: `SprDraftsService` writes the drafts, and routing,
 * deciding and ordering are area 2's workflow.
 */
@Injectable()
export class SprsService {
  constructor(
    @Inject(SprDirectory) private readonly directory: SprDirectory,
    @Inject(ItemLookup) private readonly items: ItemLookup,
    @Inject(VendorLookup) private readonly vendors: VendorLookup,
    @Inject(SprRepository)
    private readonly drafts: Pick<SprRepository, "findByNo">,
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

  /** A draft, or one that was voided. A sample is not stored: its page is area 2's. */
  async one(recordNo: string, role: Role): Promise<SprDraftDetail> {
    const draft = await this.drafts.findByNo(recordNo);
    if (!draft) throw new NotFoundError("SPR");
    return sprDraftDetailOf(draft, await this.namesOf([draft.toFacts()]), role);
  }

  private async rowsFor(role: Role): Promise<readonly SprRow[]> {
    const sprs = await this.directory.list();
    const names = await this.namesOf(sprs);
    return sprs.map((facts) => sprRowOf(facts, names, role));
  }

  private async namesOf(sprs: readonly SprFacts[]): Promise<SprNames> {
    const [items, vendors] = await Promise.all([
      this.items.wordsOf(sprs.map(({ itemNo }) => itemNo)),
      this.vendors.namesOf(sprs.map(({ vendorNo }) => vendorNo)),
    ]);
    return { items, vendors };
  }
}
