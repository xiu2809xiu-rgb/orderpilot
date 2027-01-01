import type { Role, TaskKind } from "@orderpilot/shared";
import { sprWaitingOnOf, type SprFlowStatus } from "./spr-state-machine.js";

/** The task of whoever holds an SPR. */
export interface SprTask {
  readonly kind: TaskKind;
  readonly title: string;
  readonly role: Role;
}

/**
 * An SPR of its own flow waits on one thing at a time, so each status has one
 * task, or none once nothing is left to do. Whose it is stays the machine's to
 * say. A new status does not compile until it is given its task here.
 */
const TASK_IN: Readonly<
  Record<SprFlowStatus, Pick<SprTask, "kind" | "title"> | null>
> = {
  WithCoordinator: {
    kind: "ROUTE_SPR",
    title: "Send the SPR to the approvers",
  },
  WithApprovers: { kind: "APPROVE_SPR", title: "Approve or reject the SPR" },
  Approved: {
    kind: "HAND_BACK_SPR",
    title: "Hand the SPR back to the product manager",
  },
  Rejected: { kind: "RAISE_SPR", title: "Correct the SPR and send it again" },
  HandedBack: { kind: "PLACE_VENDOR_PO", title: "Place the vendor PO" },
  Ordered: null,
  Withdrawn: null,
};

export function sprTaskIn(status: SprFlowStatus): SprTask | null {
  const task = TASK_IN[status];
  const holder = sprWaitingOnOf({ status });
  return task && holder ? { ...task, role: holder.role } : null;
}
