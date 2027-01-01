import { DEFAULT_TASK_SLAS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  SPR_FLOW_STATUSES,
  sprWaitingOnOf,
  type SprFlowStatus,
} from "./spr-state-machine.js";
import { sprTaskIn } from "./spr-task.js";
import { SPR_TASK_KINDS } from "./task-amounts.js";

describe("the one task an SPR of its own flow has (#251, point 1)", () => {
  it("is the coordinator's, then the approvers', then the coordinator's, then the product manager's", () => {
    const tasks = SPR_FLOW_STATUSES.map((status) => {
      const task = sprTaskIn(status);
      return [status, task && `${task.kind} ${task.role}`];
    });
    expect(Object.fromEntries(tasks)).toEqual({
      WithCoordinator: "ROUTE_SPR SUPPORT",
      WithApprovers: "APPROVE_SPR APPROVER",
      Approved: "HAND_BACK_SPR SUPPORT",
      Rejected: "RAISE_SPR PRODUCT_MANAGER",
      HandedBack: "PLACE_VENDOR_PO PRODUCT_MANAGER",
      Ordered: null,
      Withdrawn: null,
    });
  });

  it.each(SPR_FLOW_STATUSES)(
    "goes to whoever the machine says holds it at %s",
    (status) => {
      expect(sprTaskIn(status)?.role).toBe(sprWaitingOnOf({ status })?.role);
    },
  );

  it("has a time to be done in, and an amount masked as a cost, whichever task it is", () => {
    const timed = DEFAULT_TASK_SLAS.map((sla) => sla.taskKind);
    const kinds = SPR_FLOW_STATUSES.flatMap((status: SprFlowStatus) => {
      const task = sprTaskIn(status);
      return task ? [task.kind] : [];
    });
    expect(new Set(kinds)).toEqual(SPR_TASK_KINDS);
    for (const kind of kinds) expect(timed, kind).toContain(kind);
  });
});
