import { SPR_STAGES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { SALES_FLOW_KEY } from "./sales-flow.js";
import { SPR_FLOW, sprDecisionOf, sprStageOf } from "./spr-flow.js";
import {
  SPR_FLOW_STATUSES,
  sprWaitingOnOf,
  SprStateMachine,
  type SprCommand,
} from "./spr-state-machine.js";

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

describe("the decision beside the stage", () => {
  const machine = new SprStateMachine();
  const actor = {
    kind: "user",
    userId: "one-person",
    name: "Test person",
    role: "APPROVER",
  } as const;
  const at = new Date("2027-01-04T02:00:00.000Z");
  const routed: SprCommand = { type: "ROUTED" };
  const approved: SprCommand = { type: "APPROVED" };
  const rejected: SprCommand = { type: "REJECTED", reason: "Enough cover" };
  const withdrawn: SprCommand = { type: "WITHDRAWN", reason: "Called off" };

  // Each path walked by the machine, so no state here is one it cannot reach.
  it.each([
    ["while the coordinator has it", [], null],
    ["while nobody has decided", [routed], null],
    ["once approved", [routed, approved], "approved"],
    [
      "once handed back",
      [routed, approved, { type: "HANDED_BACK" }],
      "approved",
    ],
    [
      "once ordered",
      [routed, approved, { type: "HANDED_BACK" }, { type: "VENDOR_PO_PLACED" }],
      "approved",
    ],
    ["once rejected", [routed, rejected], "rejected"],
    [
      "once a decision is undone",
      [routed, approved, { type: "DECISION_UNDONE" }],
      null,
    ],
    [
      "once a rejected one is sent again",
      [routed, rejected, { type: "SUBMITTED" }],
      null,
    ],
    ["when withdrawn before a decision", [routed, withdrawn], null],
    [
      "when withdrawn after the rejection",
      [routed, rejected, withdrawn],
      "rejected",
    ],
  ] as readonly (readonly [string, readonly SprCommand[], string | null])[])(
    "%s",
    (_, commands, expected) => {
      const { state } = commands.reduce(
        (last, command) => machine.apply(last.state, command, actor, at),
        machine.start(actor, at),
      );
      expect(sprDecisionOf(state)).toBe(expected);
    },
  );
});
