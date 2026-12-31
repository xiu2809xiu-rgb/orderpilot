import { Inject, Injectable } from "@nestjs/common";
import type { SampleSpr } from "@orderpilot/synthetic-data";
import { OrderWorkflowService } from "../../workflows/order-workflow.service.js";
import {
  followsItsOrder,
  standingOfSample,
  type CoveredOrder,
} from "../domain/sample-standing.js";
import type { SprStanding } from "../domain/spr-facts.js";

/** What is asked of area 2's workflow. An order that it never ran is left out of the answer. */
export interface CoveredOrders {
  statusOfMany(
    orderNos: readonly string[],
  ): Promise<ReadonlyMap<string, CoveredOrder>>;
}

/**
 * Where SPRs stand. This is the one class that knows whom to ask for it, so
 * the list, the item page and whatever comes next cannot disagree. Area 2's
 * state machine keeps the answer for the samples, on the orders they cover.
 */
@Injectable()
export class SprStandings {
  constructor(
    @Inject(OrderWorkflowService) private readonly workflow: CoveredOrders,
  ) {}

  /** Says where each of these stands. All of them cost one question, and none costs nothing. */
  async ofSamples(
    sprs: readonly SampleSpr[],
  ): Promise<(spr: SampleSpr) => SprStanding> {
    const covered = sprs.filter(followsItsOrder).map(({ orderNo }) => orderNo);
    const orders =
      covered.length > 0
        ? await this.workflow.statusOfMany(covered)
        : undefined;
    return (spr) => standingOfSample(spr, orders?.get(spr.orderNo));
  }
}
