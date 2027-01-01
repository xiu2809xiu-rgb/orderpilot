import { Inject, Injectable } from "@nestjs/common";
import { USD } from "@orderpilot/shared";
import type { SampleSpr } from "@orderpilot/synthetic-data";
import {
  SYNTHETIC_SOURCE,
  type DatasetSource,
} from "../../../common/synthetic-source.js";
import type { SprFacts, SprStanding } from "../domain/spr-facts.js";
import { SprStandings } from "./spr-standings.js";

export interface SprListOptions {
  /** Only the SPRs that ask for this item. */
  readonly itemNo?: string;
}

function factsOf(spr: SampleSpr, standing: SprStanding): SprFacts {
  const asked = standing.state !== "suggested";
  return {
    ...standing,
    recordNo: spr.recordNo,
    source: "sample",
    itemNo: spr.itemNo,
    vendorNo: spr.vendorNo,
    quantity: spr.quantity,
    unitCost: spr.unitCost,
    currencyCode: USD,
    requestedBy: asked ? spr.requestedBy : null,
    requestedAt: asked ? spr.requestedAt : null,
    needBy: spr.needBy,
    purchaseOrderNo: spr.navisionNo,
    orderNo: spr.orderNo,
  };
}

/**
 * Every SPR there is, for whoever shows more than one: the list and the item
 * page. All of them are samples today, because no screen makes an SPR that is
 * stored. Those join here, and nobody who asks has to change.
 */
@Injectable()
export class SprDirectory {
  constructor(
    @Inject(SYNTHETIC_SOURCE) private readonly dataset: DatasetSource,
    @Inject(SprStandings) private readonly standings: SprStandings,
  ) {}

  async list({ itemNo }: SprListOptions = {}): Promise<readonly SprFacts[]> {
    const samples = this.dataset().sprs.filter(
      (spr) => itemNo === undefined || spr.itemNo === itemNo,
    );
    const standingOf = await this.standings.ofSamples(samples);
    return samples.map((spr) => factsOf(spr, standingOf(spr)));
  }
}
