export const DECISIONS = ["pending", "approved", "rejected"] as const;
export type Decision = (typeof DECISIONS)[number];

/** Why a claim was refused, in the order the rules look. Fixed words: they go to the audit trail and the error's details. */
export const REFUSAL_REASONS = [
  "unknown-approval",
  "wrong-connector",
  "not-approved",
  "already-used",
  "expired",
  "hash-differs",
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** What the rules need of a stored approval, and nothing else. */
export interface ClaimableRow {
  readonly connectorKey: string;
  readonly decision: Decision;
  readonly consumedAt: Date | null;
  readonly expiresAt: Date;
  readonly previewHash: string;
}

/**
 * The first reason an approval cannot be spent, or null when it can. The
 * database claim applies the same conditions in one update; this explains a
 * claim that changed no row, and a unit test holds both to the same order.
 */
export function claimRefusal(
  row: ClaimableRow | null,
  hash: string,
  now: Date,
  connectorId: string,
): RefusalReason | null {
  if (row === null) return "unknown-approval";
  if (row.connectorKey !== connectorId) return "wrong-connector";
  if (row.decision !== "approved") return "not-approved";
  if (row.consumedAt !== null) return "already-used";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  if (row.previewHash !== hash) return "hash-differs";
  return null;
}

/** Compares user ids and never roles: two people with the same role are two people, one person is one. */
export function selfApproval(proposerId: string, approverId: string): boolean {
  return proposerId === approverId;
}
