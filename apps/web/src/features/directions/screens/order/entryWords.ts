import type { PoRevisionState, SalesOrderDetail } from "@orderpilot/shared";

/** The sentence for a submitted order, by whether a revised PO can change it. */
const SUBMITTED = {
  open: "revisable",
  "pi-sent": "piSent",
  "on-hold": "onHold",
  finished: "submitted",
} as const satisfies Record<PoRevisionState, string>;

/**
 * Which sentence says what may still become of an order: for a submitted one,
 * whether a revised PO can change it; for any other, its entry state.
 */
export function entryWordsOf(
  detail: SalesOrderDetail,
): (typeof SUBMITTED)[PoRevisionState] | "draft" | "void" | "sample" {
  // While a release runs, the API may still be the one that does not say it.
  if (detail.poRevision) return SUBMITTED[detail.poRevision];
  return detail.captureState ?? "sample";
}
