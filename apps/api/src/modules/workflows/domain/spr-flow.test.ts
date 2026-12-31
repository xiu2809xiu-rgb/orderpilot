import { SPR_STAGES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { SALES_FLOW_KEY } from "./sales-flow.js";
import { SPR_FLOW, sprStageOf } from "./spr-flow.js";
import { SPR_FLOW_STATUSES, sprWaitingOnOf } from "./spr-state-machine.js";

describe("the SPR's flow as a definition", () => {
  it("is a flow of its own, beside the sales order's", () => {
    expect(SPR_FLOW.key).toBe("stock-purchase");
    expect(SPR_FLOW.key).not.toBe(SALES_FLOW_KEY);
  });

  it("lists every step an SPR can wait on, once, with the role the machine names", () => {
    const waits = SPR_FLOW_STATUSES.flatMap((status) => {
      const waitingOn = sprWaitingOnOf({ status });
      return waitingOn ? [[waitingOn.step, waitingOn.role]] : [];
    });
    const steps = SPR_FLOW.config.steps.map((step) => [
      step.key,
      step.ownerRole,
    ]);
    expect(steps).toHaveLength(new Set(steps.map(([key]) => key)).size);
    expect(new Set(steps.map(String))).toEqual(new Set(waits.map(String)));
  });
});

describe("the stage an SPR's page shows", () => {
  it.each([
    ["WithCoordinator", "with-coordinator"],
    ["WithApprovers", "with-approvers"],
    ["Approved", "decided"],
    ["Rejected", "decided"],
    ["HandedBack", "handed-back"],
    ["Ordered", "ordered"],
    ["Withdrawn", "withdrawn"],
  ] as const)("at %s is %s", (status, stage) => {
    expect(sprStageOf(status)).toBe(stage);
  });

  it("is never the samples' suggestion, because a submitted SPR is raised", () => {
    const shown = new Set(SPR_FLOW_STATUSES.map(sprStageOf));
    expect(shown).toEqual(
      new Set(SPR_STAGES.filter((stage) => stage !== "suggested")),
    );
  });
});
