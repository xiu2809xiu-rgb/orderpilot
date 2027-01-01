import type { Role, SprState } from "@orderpilot/shared";

/**
 * The team whose move an SPR waits for. A draft waits for whoever raises SPRs,
 * the product managers by default, and an approved one still needs its vendor
 * PO placed. Null where nobody has anything left to do.
 */
export const HOLDER: Readonly<Record<SprState, Role | null>> = {
  draft: "PRODUCT_MANAGER",
  suggested: "PRODUCT_MANAGER",
  "with-approvers": "APPROVER",
  rejected: "PRODUCT_MANAGER",
  approved: "PRODUCT_MANAGER",
  ordered: null,
  void: null,
};
