import {
  compareDecimal,
  isDecimalString,
  lineAmount,
  USD,
  type FIELD_ORIGINS,
  type Role,
  type SPR_DECISIONS,
  type SprBasis,
} from "@orderpilot/shared";
import { ConflictError } from "../../../common/domain-error.js";
import { SprSuggestion } from "./spr-suggestion.js";

type FieldOrigin = (typeof FIELD_ORIGINS)[number];

export interface SprPerson {
  readonly userId: string;
  readonly name: string;
  readonly role: Role;
}

/** Where a person's field came from. The cost has none, so that it is never sent unmasked among them. */
export interface SprOrigins {
  readonly vendor: FieldOrigin;
  readonly quantity: FieldOrigin;
  readonly neededBy: FieldOrigin;
}

/** What a product manager submits: an item to buy, and the stock it is raised from. */
export interface SprSubmission {
  /** 1 the first time, and one higher for each correction after a rejection. */
  readonly submissionNo: number;
  readonly submittedBy: SprPerson;
  readonly submittedAt: Date;
  /** Named as it was at the submission. A record is matched by its number, never its name. */
  readonly item: { readonly no: string; readonly description: string };
  readonly vendor: { readonly no: string; readonly name: string };
  readonly quantity: string;
  readonly unitCost: string;
  readonly currencyCode: string;
  readonly reason: string;
  /** A day, as YYYY-MM-DD. */
  readonly neededBy: string;
  readonly stock: Pick<
    SprBasis,
    | "inventory"
    | "qtyOnSalesOrder"
    | "qtyOnPurchOrder"
    | "runRate3m"
    | "monthsOfCover"
  > & {
    /** The approvers decide a day or more later, so they see how old the figures are. */
    readonly readAt: Date;
  };
  readonly origins: SprOrigins;
}

/** Who sent it to the approvers, and so may not decide it (area 4's policy). */
export interface SprRouting {
  readonly byUserId: string;
  readonly by: string;
  readonly at: string;
}

export interface SprDecision extends SprRouting {
  readonly outcome: (typeof SPR_DECISIONS)[number];
  readonly comment: string;
}

/** An SPR raised from stock, as it is kept: its latest submission, and who acted on that. */
export interface StockSpr extends Omit<SprSubmission, "submittedAt" | "stock"> {
  readonly submittedAt: string;
  /** The quantity times the unit cost, to the cent: what a limit is judged against. */
  readonly amount: string;
  /** No order is behind it, so what one ordered and was short of are null. */
  readonly basis: SprBasis;
  readonly stockReadAt: string;
  readonly routed: SprRouting | null;
  readonly decision: SprDecision | null;
}

/**
 * The record of a submission, or a refusal. A correction starts a new round, so
 * nobody has routed or decided it. The refusals reach whoever submitted it,
 * whatever they may see, so none names a cost or an amount.
 */
export function stockSprOf(submission: SprSubmission): StockSpr {
  const { stock, submittedAt, ...kept } = submission;
  const reason = submission.reason.trim();
  if (reason === "") {
    throw new ConflictError("Say why this stock is needed.");
  }
  if (!isAboveZero(submission.quantity)) {
    throw new ConflictError("The quantity must be a number above zero.");
  }
  return {
    ...kept,
    reason,
    submittedAt: submittedAt.toISOString(),
    amount: amountOf(submission),
    basis: basisOf(stock),
    stockReadAt: stock.readAt.toISOString(),
    routed: null,
    decision: null,
  };
}

function amountOf({ quantity, unitCost, currencyCode }: SprSubmission): string {
  // The approval limits are in US dollars, and compare plain figures.
  if (currencyCode !== USD) {
    throw new ConflictError("The unit cost must be in US dollars.");
  }
  // A cost of zero or less would make an amount that is under every limit.
  if (!isAboveZero(unitCost)) {
    throw new ConflictError("The item has no unit cost that can be used.");
  }
  const amount = lineAmount(quantity, unitCost);
  if (amount === null || !isAboveZero(amount)) {
    throw new ConflictError(
      "The amount of this SPR cannot be worked out. Check its quantity.",
    );
  }
  return amount;
}

function basisOf(stock: SprSubmission["stock"]): SprBasis {
  const { inventory, qtyOnSalesOrder, qtyOnPurchOrder } = stock;
  const { runRate3m, monthsOfCover } = stock;
  const needed = [inventory, qtyOnSalesOrder, qtyOnPurchOrder, runRate3m];
  const readable =
    needed.every(isDecimalString) &&
    (monthsOfCover === null || isDecimalString(monthsOfCover));
  if (!readable) {
    throw new ConflictError(
      "The stock figures of this item cannot be read. Try again once they can.",
    );
  }
  return {
    ordered: null,
    inventory,
    qtyOnSalesOrder,
    qtyOnPurchOrder,
    availableStock: SprSuggestion.availableStock(stock),
    shortfall: null,
    runRate3m,
    monthsOfCover,
  };
}

function isAboveZero(value: string): boolean {
  return isDecimalString(value) && compareDecimal(value, "0") > 0;
}
