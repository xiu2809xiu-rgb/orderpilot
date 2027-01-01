import type { OrderStatus, PoRevisionState } from "@orderpilot/shared";

/** Statuses after the PI went out, which a new PO version may no longer change. */
const AFTER_THE_PI: readonly OrderStatus[] = [
  "AwaitingPayment",
  "Paid",
  "Packing",
  "Invoiced",
  "Released",
  "AwaitingShippingDocuments",
];

/**
 * Whether a confirmed PO version may change an order, or what stands in the
 * way. It is one rule for two askers: the hand-off that takes the version, and
 * the order's page, which has to say so before anybody types a PO in vain
 * (ADR 0074, decision 22).
 */
export function poRevisionOf({
  status,
  resumeTo,
  holds,
}: {
  readonly status: OrderStatus;
  readonly resumeTo: OrderStatus | null;
  readonly holds: readonly string[];
}): PoRevisionState {
  const where = status === "OnHold" ? resumeTo : status;
  if (where === "Closed" || where === "Cancelled") return "finished";
  if (where !== null && AFTER_THE_PI.includes(where)) return "pi-sent";
  // A revised PO answers short stock. Every other hold has to be cleared first.
  if (status === "OnHold" && !(holds.length === 1 && holds[0] === "stock")) {
    return "on-hold";
  }
  return "open";
}
