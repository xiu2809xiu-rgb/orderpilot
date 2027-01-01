import {
  USD,
  compareDecimal,
  sprSourceOf,
  type PatchSprBody,
  type Role,
  type SprCaptureState,
  type StockCoverState,
} from "@orderpilot/shared";
import { ConflictError } from "../../../common/domain-error.js";
import { unitCostOf } from "./spr-cost.js";
import type { SprFacts } from "./spr-facts.js";
import { HOLDER } from "./spr-holder.js";

/** What a person decides about a draft. */
export interface SprAsk {
  readonly itemNo: string;
  readonly vendorNo: string;
  readonly quantity: string;
  readonly unitCost: string;
  /** Empty until somebody says why. */
  readonly reason: string;
  readonly needBy: string | null;
}

/** The stock of the item, as master data told it at the last save. */
export interface StockAtSave {
  readonly inventory: string;
  readonly qtyOnSalesOrder: string;
  readonly qtyOnPurchOrder: string;
  /** What it sold in the three full months before. Null when nobody could read it. */
  readonly sold3m: string | null;
  /** Whether anybody could say how long the stock lasted, and if not, why. */
  readonly cover: StockCoverState;
  readonly readAt: Date;
}

/** A draft as it is first saved. The database adds the version and the times. */
export interface NewSprDraft extends SprAsk {
  readonly recordNo: string;
  readonly stock: StockAtSave;
  readonly createdBy: string;
}

export interface StoredSprDraft extends Omit<NewSprDraft, "createdBy"> {
  readonly captureState: SprCaptureState;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/**
 * An SPR that somebody is still writing, or has given up. It knows of no limit,
 * no approver and no decision: those begin when an SPR is submitted, and they
 * are area 2's.
 */
export class SprDraft {
  constructor(readonly stored: StoredSprDraft) {}

  get isDraft(): boolean {
    return this.stored.captureState === "draft";
  }

  requireDraft(): void {
    if (!this.isDraft)
      throw new ConflictError(
        `SPR ${this.stored.recordNo} is void, so it cannot be changed. Only a draft can.`,
      );
  }

  /**
   * What the draft asks for once `sent` is saved: the rest stays as it is. The
   * cost stays too while the item does. Another item has a cost of its own.
   */
  edit(
    sent: Omit<PatchSprBody, "version">,
    costOnCard: string,
    role: Role,
  ): SprAsk {
    const was = this.stored;
    const itemNo = sent.itemNo ?? was.itemNo;
    return {
      itemNo,
      vendorNo: sent.vendorNo ?? was.vendorNo,
      quantity: sent.quantity ?? was.quantity,
      unitCost: unitCostOf({
        sent: sent.unitCost,
        kept: itemNo === was.itemNo ? was.unitCost : undefined,
        onCard: costOnCard,
        role,
      }),
      reason: sent.reason ?? was.reason,
      needBy: sent.needBy === undefined ? was.needBy : sent.needBy,
    };
  }

  /** What a save changes, by name alone: a value may be a cost. "5" and "5.000" are one quantity. */
  changesIn(ask: SprAsk): readonly string[] {
    const was = this.stored;
    const changed: Readonly<Record<keyof SprAsk, boolean>> = {
      itemNo: ask.itemNo !== was.itemNo,
      vendorNo: ask.vendorNo !== was.vendorNo,
      quantity: compareDecimal(ask.quantity, was.quantity) !== 0,
      unitCost: compareDecimal(ask.unitCost, was.unitCost) !== 0,
      reason: ask.reason !== was.reason,
      needBy: ask.needBy !== was.needBy,
    };
    return Object.entries(changed)
      .filter(([, different]) => different)
      .map(([field]) => field);
  }

  /** The draft as the one list of every SPR holds it. Nobody has asked for it yet. */
  toFacts(): SprFacts {
    const { captureState, createdAt, recordNo } = this.stored;
    const by = HOLDER[captureState];
    return {
      state: captureState,
      held: by && { by, since: createdAt.toISOString() },
      recordNo,
      source: sprSourceOf(recordNo),
      itemNo: this.stored.itemNo,
      vendorNo: this.stored.vendorNo,
      quantity: this.stored.quantity,
      unitCost: this.stored.unitCost,
      currencyCode: USD,
      requestedBy: null,
      requestedAt: null,
      needBy: this.stored.needBy,
      purchaseOrderNo: null,
      orderNo: null,
    };
  }
}
