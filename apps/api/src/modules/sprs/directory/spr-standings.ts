import { Inject, Injectable } from "@nestjs/common";
import type { SampleSpr } from "@orderpilot/synthetic-data";
import { OrderWorkflowService } from "../../workflows/order-workflow.service.js";
import {
  followsItsOrder,
  standingOfSample,
  type CoveredOrder,
} from "../domain/sample-standing.js";
import type { SprStanding } from "../domain/spr-facts.js";

/** What is asked of area 2's workflow. */
export interface CoveredOrders {
  /** An order that the workflow never ran is left out of the answer. */
  statusOfMany(
    orderNos: readonly string[],
  ): Promise<ReadonlyMap<string, CoveredOrder>>;
  /** Which of these orders, whose SPR is approved, have their vendor PO placed. */
  withVendorPoPlaced(orderNos: readonly string[]): Promise<ReadonlySet<string>>;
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

  /**
   * Says where each of these stands. However many they are, that is one question,
   * and a second one about those that are approved. None costs nothing.
   */
  async ofSamples(
    sprs: readonly SampleSpr[],
  ): Promise<(spr: SampleSpr) => SprStanding> {
    const covered = sprs.filter(followsItsOrder).map(({ orderNo }) => orderNo);
    if (covered.length === 0) return (spr) => standingOfSample(spr);
    const orders = await this.workflow.statusOfMany(covered);
    const approved = sprs
      .filter(
        (spr) =>
          standingOfSample(spr, orders.get(spr.orderNo)).state === "approved",
      )
      .map(({ orderNo }) => orderNo);
    const placed =
      approved.length > 0
        ? await this.workflow.withVendorPoPlaced(approved)
        : undefined;
    return (spr) =>
      standingOfSample(spr, orders.get(spr.orderNo), placed?.has(spr.orderNo));
  }
}
