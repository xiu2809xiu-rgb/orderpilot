import type { CheckResult } from "@orderpilot/shared";
import type { StatusKind } from "@/components/kit/StatusChip";

const OUTCOME_KIND: Record<CheckResult["outcome"], StatusKind> = {
  pass: "success",
  fail: "destructive",
  pending: "warning",
  overdue: "destructive",
};

/**
 * The kind (colour) of one check. The server may name it, because the colour
 * of the outcome is not always the right word: a unit price that differs from
 * Business Central is a warning although its outcome is a fail. Every place on
 * an order's page that colours a check asks here, so one check is never amber
 * in one place and red in another. A place may leave the colour out: the
 * Documents tab does for a check that waits and is not overdue.
 */
export function checkKind(
  check: Pick<CheckResult, "outcome" | "chipKind">,
): StatusKind {
  return check.chipKind ?? OUTCOME_KIND[check.outcome];
}

/** How loud a difference is: amber when it is only a warning, red when it is a failure. */
export type DifferenceTone = "warning" | "destructive";

/**
 * The tone of the checks that somebody has to look at, from their kinds: red
 * when one of them is a failure, amber when all are warnings, and none when
 * there are none. The caller leaves out a check that only waits.
 */
export function differenceTone(
  kinds: readonly StatusKind[],
): DifferenceTone | null {
  if (kinds.length === 0) return null;
  return kinds.includes("destructive") ? "destructive" : "warning";
}
