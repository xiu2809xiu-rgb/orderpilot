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

/** The team whose move an SPR waits for: an approved one still needs its vendor PO placed. */
const HOLDER: Readonly<Record<SprState, Role | null>> = {
  suggested: "PRODUCT_MANAGER",
  "with-approvers": "APPROVER",
  rejected: "PRODUCT_MANAGER",
  approved: "PRODUCT_MANAGER",
  ordered: null,
};

/**
 * Where the SPR of a short order stands, by where the order does. Null says
 * nothing about it: an order on hold is where it was held, and only an order
 * whose SPR nobody raised can be cancelled.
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
 * The steps at which somebody has a task for the SPR. Once the order's PI is
 * out, My tasks shows nobody one any more, and a cancelled order has none.
 */
const WAITS_FOR_ITS_SPR: ReadonlySet<OrderStatus> = new Set([
  "Received",
  "Confirmed",
  "StockChecked",
  "AwaitingSpr",
  "SprApproved",
]);

/**
 * False for a sample that the data set has approved: it came with its purchase
 * order, so it is ordered wherever its order stands.
 */
export const followsItsOrder = (spr: Pick<SampleSpr, "status">): boolean =>
  spr.status !== "approved";

/**
 * Where a sample SPR stands. Area 1 stores nothing about it: once somebody acts
 * on it, the order it covers moves, and says how far the SPR has got. An order
 * that the machine never ran leaves it where the data set has it.
 */
export function standingOfSample(
  spr: StandingFacts,
  order?: CoveredOrder,
  vendorPoPlaced = false,
): SprStanding {
  if (!followsItsOrder(spr)) return { state: "ordered", held: null };
  const at = order?.status === "OnHold" ? order.resumeTo : order?.status;
  const state = stateOf(
    at ? STATE_AT[at] : null,
    spr.status === "submitted",
    order?.sprRaised === true,
    vendorPoPlaced,
  );
  const by = !at || WAITS_FOR_ITS_SPR.has(at) ? HOLDER[state] : null;
  return {
    state,
    held: by && { by, since: laterOf(spr.requestedAt, order?.since) },
  };
}

function stateOf(
  told: SprState | null,
  submitted: boolean,
  raised: boolean,
  placed: boolean,
): SprState {
  if (told === null) return submitted ? "with-approvers" : "suggested";
  // A rejection sends the order back to the stock check, as if it were new.
  if (told === "suggested" && raised) return "rejected";
  if (told !== "approved") return told;
  // The stock covered the order after all, so it went on and nobody raised this.
  if (!submitted && !raised) return "suggested";
  return placed ? "ordered" : "approved";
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
