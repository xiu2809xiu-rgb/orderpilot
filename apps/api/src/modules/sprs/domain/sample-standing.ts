import type { OrderStatus, Role, SprState } from "@orderpilot/shared";
import type { SampleSpr } from "@orderpilot/synthetic-data";
import type { SprStanding } from "./spr-facts.js";

/** What area 2's state machine says of the order that a sample SPR covers. */
export interface CoveredOrder {
  readonly status: OrderStatus;
  /** What an order on hold goes on from. */
  readonly resumeTo: OrderStatus | null;
  /** Set once its SPR was raised, and still set after a rejection. */
  readonly sprRaised?: boolean | undefined;
  /** When it entered this status. */
  readonly since: Date;
}

type StandingFacts = Pick<SampleSpr, "status" | "requestedAt">;

/** The team whose move an SPR waits for. */
const HOLDER: Readonly<Record<SprState, Role | null>> = {
  suggested: "PRODUCT_MANAGER",
  "with-approvers": "APPROVER",
  rejected: "PRODUCT_MANAGER",
  approved: null,
  ordered: null,
};

/**
 * Where the SPR of a short order stands, by where the order does. Null says
 * nothing about it: an order on hold is where it was held, and with a cancelled
 * one its SPR stays what it was, and waits for nobody.
 */
const STATE_AT: Readonly<Record<OrderStatus, SprState | null>> = {
  Received: "suggested",
  Confirmed: "suggested",
  StockChecked: "suggested",
  AwaitingSpr: "with-approvers",
  SprApproved: "approved",
  AwaitingPayment: "approved",
  Paid: "approved",
  Packing: "approved",
  Invoiced: "approved",
  Released: "approved",
  AwaitingShippingDocuments: "approved",
  Closed: "approved",
  OnHold: null,
  Cancelled: null,
};

/**
 * False for a sample that the data set has approved: it came with its purchase
 * order, so it is ordered wherever its order stands.
 */
export const followsItsOrder = (spr: Pick<SampleSpr, "status">): boolean =>
  spr.status !== "approved";

/**
 * Where a sample SPR stands. It has no record of its own: once somebody acts on
 * it, the order it covers moves, and says how far the SPR has got. An order that
 * the machine never ran leaves it where the data set has it.
 */
export function standingOfSample(
  spr: StandingFacts,
  order?: CoveredOrder,
): SprStanding {
  if (!followsItsOrder(spr)) return { state: "ordered", held: null };
  const at = order?.status === "OnHold" ? order.resumeTo : order?.status;
  const told = at ? STATE_AT[at] : null;
  const own = spr.status === "submitted" ? "with-approvers" : "suggested";
  // A rejection sends the order back to the stock check, as if it were new.
  const state =
    told === "suggested" && order?.sprRaised ? "rejected" : (told ?? own);
  const by = at === "Cancelled" ? null : HOLDER[state];
  return {
    state,
    held: by && { by, since: laterOf(spr.requestedAt, order?.since) },
  };
}

/**
 * The samples are dated anew each day while a database keeps the day it was
 * filled, so an order can have moved before the SPR was asked for. Nobody holds
 * an SPR longer than it has been there.
 */
function laterOf(requestedAt: string, movedAt: Date | undefined): string {
  const requested = new Date(requestedAt);
  return (movedAt && movedAt > requested ? movedAt : requested).toISOString();
}
