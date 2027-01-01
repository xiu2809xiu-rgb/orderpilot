import type { SPR_DECISIONS, SPR_STAGES } from "@orderpilot/shared";
import type { StepDefinition } from "./sales-flow.js";
import type { SprFlowStatus, SprSnapshot } from "./spr-state-machine.js";

/** What an SPR waits on, in order. The moves between them are the state machine's. */
const STEPS: readonly StepDefinition[] = [
  {
    key: "submitted",
    label: "SPR submitted",
    ownerRole: "PRODUCT_MANAGER",
    optional: false,
  },
  {
    key: "routed",
    label: "Sent to the approvers",
    ownerRole: "SUPPORT",
    optional: false,
  },
  {
    key: "decided",
    label: "SPR decided",
    ownerRole: "APPROVER",
    optional: false,
  },
  {
    key: "handed-back",
    label: "Handed back",
    ownerRole: "SUPPORT",
    optional: false,
  },
  {
    key: "vendor-po-placed",
    label: "Vendor PO placed",
    ownerRole: "PRODUCT_MANAGER",
    optional: false,
  },
];

/**
 * The SPR's own flow, as its `WorkflowDefinition` row. A release runs the
 * migrations and not the seed (ADR 0086), so a migration adds this row as well
 * as the seed. Both use this id, because the seeded SPRs point at it. A change
 * here is a new version with a migration of its own, never an edit.
 */
export const SPR_FLOW = {
  id: "00000000-0000-4000-8000-0000000927c2",
  key: "stock-purchase",
  version: 1,
  name: "Stock purchase",
  description:
    "An SPR from its submission to its vendor PO. No order waits on it.",
  config: { steps: STEPS },
} as const;

export type SprStage = (typeof SPR_STAGES)[number];
export type SprDecision = (typeof SPR_DECISIONS)[number];

/**
 * What an SPR's page calls each status. A decided SPR is one stage either way:
 * its decision says which. A new status does not compile until it has a stage.
 */
const STAGE_OF: Readonly<Record<SprFlowStatus, SprStage>> = {
  WithCoordinator: "with-coordinator",
  WithApprovers: "with-approvers",
  Approved: "decided",
  Rejected: "decided",
  HandedBack: "handed-back",
  Ordered: "ordered",
  Withdrawn: "withdrawn",
};

export function sprStageOf(status: SprFlowStatus): SprStage {
  return STAGE_OF[status];
}

/** How a decided SPR was decided, which its stage leaves out; null while nobody has. */
export function sprDecisionOf({
  status,
  decidedByUserId,
}: Pick<SprSnapshot, "status" | "decidedByUserId">): SprDecision | null {
  if (decidedByUserId === null) return null;
  // One that was decided can be withdrawn only after a rejection.
  return status === "Rejected" || status === "Withdrawn"
    ? "rejected"
    : "approved";
}
