import { ROLES, type Role } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../../common/domain-error.js";
import type { OrderActor } from "./order-state-machine.js";
import {
  SPR_FLOW_STATUSES,
  SPR_TRANSITION_EVENTS,
  SprStateMachine,
  sprWaitingOnOf,
  type SprCommand,
  type SprFlowStatus,
  type SprSnapshot,
} from "./spr-state-machine.js";

const AT = new Date("2026-12-31T02:00:00.000Z");
const EARLIER = "2026-12-30T00:00:00.000Z";

const machine = new SprStateMachine();

/** One user per role, so that "the same person" and "the same role" stay apart. */
function person(role: Role, userId = `user-${role}`): OrderActor {
  return { kind: "user", userId, name: `Test ${role}`, role };
}

const RAISER = person("PRODUCT_MANAGER");
const COORDINATOR = person("SUPPORT");
const DECIDER = person("APPROVER");
const SYSTEM: OrderActor = { kind: "system", name: "spr-handoff" };

const DECIDED: readonly SprFlowStatus[] = [
  "Approved",
  "Rejected",
  "HandedBack",
  "Ordered",
];

function snapshot(
  status: SprFlowStatus,
  changes: Partial<SprSnapshot> = {},
): SprSnapshot {
  return {
    status,
    raisedByUserId: "user-PRODUCT_MANAGER",
    decidedByUserId: DECIDED.includes(status) ? "user-APPROVER" : null,
    enteredAt: EARLIER,
    ...changes,
  };
}

interface CommandCase {
  readonly command: SprCommand;
  readonly actor: OrderActor;
  /** The one role that may try it; null when area 4's policy says who. */
  readonly role: Role | null;
  /** Every status the event is legal from, with the status it leads to. */
  readonly legal: Partial<Record<SprFlowStatus, SprFlowStatus>>;
}

// Written out by hand, not read from the machine's table: a test that derived
// this list from the table would pass whatever the table said.
const CASES: readonly CommandCase[] = [
  {
    command: { type: "SUBMITTED" },
    actor: RAISER,
    role: "PRODUCT_MANAGER",
    legal: { Rejected: "WithCoordinator" },
  },
  {
    command: { type: "ROUTED" },
    actor: COORDINATOR,
    role: null,
    legal: { WithCoordinator: "WithApprovers" },
  },
  {
    command: { type: "APPROVED" },
    actor: DECIDER,
    role: null,
    legal: { WithApprovers: "Approved" },
  },
  {
    command: { type: "REJECTED", reason: "Cover is already four months" },
    actor: DECIDER,
    role: null,
    legal: { WithApprovers: "Rejected" },
  },
  {
    command: { type: "DECISION_UNDONE" },
    actor: DECIDER,
    role: null,
    legal: { Approved: "WithApprovers", Rejected: "WithApprovers" },
  },
  {
    command: { type: "HANDED_BACK" },
    actor: COORDINATOR,
    role: null,
    legal: { Approved: "HandedBack" },
  },
  {
    command: { type: "VENDOR_PO_PLACED" },
    actor: RAISER,
    role: null,
    legal: { HandedBack: "Ordered" },
  },
  {
    command: { type: "PLACEMENT_UNDONE" },
    actor: RAISER,
    role: null,
    legal: { Ordered: "HandedBack" },
  },
  {
    command: { type: "WITHDRAWN", reason: "Raised for the wrong item" },
    actor: RAISER,
    role: "PRODUCT_MANAGER",
    legal: {
      WithCoordinator: "Withdrawn",
      WithApprovers: "Withdrawn",
      Rejected: "Withdrawn",
    },
  },
];

function refusal(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error("Expected a refusal, and the machine allowed it");
}

function firstLegal(c: CommandCase): SprFlowStatus {
  const [status] = Object.keys(c.legal);
  return status as SprFlowStatus;
}

describe("every SPR status against every event", () => {
  const every = CASES.flatMap((c) =>
    SPR_FLOW_STATUSES.map((status) => ({ ...c, status })),
  );

  it.each(every)(
    "$command.type from $status does what the list says",
    ({ command, actor, legal, status }) => {
      // Frozen, so a change to the state it is given throws.
      const state = Object.freeze(snapshot(status));
      const to = legal[status];

      if (to) {
        const result = machine.apply(state, command, actor, AT);
        expect(result.state.status).toBe(to);
        expect(result.state.enteredAt).toBe(AT.toISOString());
        expect(result.event).toEqual({
          type: command.type,
          from: status,
          to,
          actor,
          at: AT,
          reason: "reason" in command ? command.reason : null,
        });
        expect(result.waitingOn).toEqual(sprWaitingOnOf(result.state));
      } else {
        const error = refusal(() => machine.apply(state, command, actor, AT));
        expect(error.code).toBe("CONFLICT");
        expect(error.httpStatus).toBe(409);
        expect(error.message).toContain(status);
      }
    },
  );

  it("lists a case for every event the machine has, so a new one cannot go untested", () => {
    expect(new Set(CASES.map((c) => c.command.type))).toEqual(
      new Set(SPR_TRANSITION_EVENTS),
    );
  });

  it("covers every status and every event", () => {
    expect(every).toHaveLength(7 * 9);
  });

  it("lets nothing follow a withdrawn SPR", () => {
    for (const c of CASES) {
      const error = refusal(() =>
        machine.apply(snapshot("Withdrawn"), c.command, c.actor, AT),
      );
      expect(error.code).toBe("CONFLICT");
    }
  });
});

describe("submitting a new SPR", () => {
  it("starts with the coordinator, and keeps who raised it", () => {
    const { state, event, waitingOn } = machine.start(RAISER, AT);

    expect(state).toEqual({
      status: "WithCoordinator",
      raisedByUserId: "user-PRODUCT_MANAGER",
      decidedByUserId: null,
      enteredAt: AT.toISOString(),
    });
    expect(event).toEqual({
      type: "SUBMITTED",
      from: null,
      to: "WithCoordinator",
      actor: RAISER,
      at: AT,
      reason: null,
    });
    expect(waitingOn).toEqual({ step: "routed", role: "SUPPORT" });
  });

  it.each(ROLES.filter((role) => role !== "PRODUCT_MANAGER"))(
    "refuses one from %s",
    (role) => {
      expect(refusal(() => machine.start(person(role), AT)).code).toBe(
        "FORBIDDEN",
      );
    },
  );

  it("refuses one from the system, because a person raises an SPR and the AI never does", () => {
    expect(refusal(() => machine.start(SYSTEM, AT)).code).toBe("FORBIDDEN");
  });
});

describe("who may make each SPR move", () => {
  const byRole = CASES.filter((c) => c.role !== null);
  const byPolicy = CASES.filter((c) => c.role === null);

  it.each(
    byRole.flatMap((c) =>
      ROLES.filter((wrong) => wrong !== c.role).map((wrong) => ({
        ...c,
        wrong,
      })),
    ),
  )("refuses $command.type by $wrong", ({ wrong, ...c }) => {
    const state = snapshot(firstLegal(c));
    expect(
      refusal(() => machine.apply(state, c.command, person(wrong), AT)).code,
    ).toBe("FORBIDDEN");
  });

  it.each(byPolicy)(
    "lets any role try $command.type, for area 4's policy to judge",
    (c) => {
      for (const role of ROLES) {
        expect(machine.mayMake(c.command.type, person(role))).toBe(true);
        // The same person decided it, whatever their role, so that undo gets past.
        const state = snapshot(firstLegal(c), {
          decidedByUserId: `user-${role}`,
        });
        expect(() =>
          machine.apply(state, c.command, person(role), AT),
        ).not.toThrow();
      }
    },
  );

  it.each(CASES)("refuses $command.type by the system", (c) => {
    expect(machine.mayMake(c.command.type, SYSTEM)).toBe(false);
    expect(
      refusal(() =>
        machine.apply(snapshot(firstLegal(c)), c.command, SYSTEM, AT),
      ).code,
    ).toBe("FORBIDDEN");
  });

  it("says no by role before it says anything about the SPR's status", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("Ordered"),
        { type: "SUBMITTED" },
        person("WAREHOUSE"),
        AT,
      ),
    );
    expect(error.code).toBe("FORBIDDEN");
    expect(error.message).not.toContain("Ordered");
  });
});

describe("placing the vendor PO", () => {
  it("is Support's too, and still waits on the product manager (A-51)", () => {
    const support = person("SUPPORT", "another-support-user");
    const { state } = machine.apply(
      snapshot("HandedBack"),
      { type: "VENDOR_PO_PLACED" },
      support,
      AT,
    );
    expect(state.status).toBe("Ordered");
    // Who placed it is not who raised it: the raiser stays on the SPR.
    expect(state.raisedByUserId).toBe("user-PRODUCT_MANAGER");
    expect(sprWaitingOnOf(snapshot("HandedBack"))?.role).toBe(
      "PRODUCT_MANAGER",
    );
  });
});

describe("a decision and its undo", () => {
  it.each(["APPROVED", "REJECTED"] as const)(
    "keeps who decided it when it is %s",
    (type) => {
      const command: SprCommand =
        type === "REJECTED" ? { type, reason: "Too much cover" } : { type };
      const { state } = machine.apply(
        snapshot("WithApprovers"),
        command,
        DECIDER,
        AT,
      );
      expect(state.decidedByUserId).toBe("user-APPROVER");
    },
  );

  it("refuses a second decision, either way, once one is made", () => {
    const other = person("APPROVER", "another-approver");
    for (const status of ["Approved", "Rejected"] as const) {
      for (const command of [
        { type: "APPROVED" },
        { type: "REJECTED", reason: "I disagree" },
      ] as const) {
        const error = refusal(() =>
          machine.apply(snapshot(status), command, other, AT),
        );
        expect(error.code).toBe("CONFLICT");
      }
    }
  });

  it.each(["Approved", "Rejected"] as const)(
    "refuses to undo an %s SPR for an approver who did not decide it",
    (status) => {
      const other = person("APPROVER", "another-approver");
      const error = refusal(() =>
        machine.apply(snapshot(status), { type: "DECISION_UNDONE" }, other, AT),
      );
      expect(error.code).toBe("FORBIDDEN");
    },
  );

  it("forgets the decider on an undo, so that any approver can decide it again", () => {
    const { state } = machine.apply(
      snapshot("Approved"),
      { type: "DECISION_UNDONE" },
      DECIDER,
      AT,
    );
    expect(state.decidedByUserId).toBeNull();

    const other = person("APPROVER", "another-approver");
    const again = machine.apply(state, { type: "APPROVED" }, other, AT);
    expect(again.state.decidedByUserId).toBe("another-approver");
  });

  it("answers a second undo with a conflict, not with who may undo it", () => {
    const { state } = machine.apply(
      snapshot("Approved"),
      { type: "DECISION_UNDONE" },
      DECIDER,
      AT,
    );
    const error = refusal(() =>
      machine.apply(state, { type: "DECISION_UNDONE" }, DECIDER, AT),
    );
    expect(error.code).toBe("CONFLICT");
  });
});

describe("a rejected SPR sent again", () => {
  it("starts a new round: no decider, and raised by whoever sent it", () => {
    const colleague = person("PRODUCT_MANAGER", "another-manager");
    const { state } = machine.apply(
      snapshot("Rejected"),
      { type: "SUBMITTED" },
      colleague,
      AT,
    );
    expect(state).toEqual({
      status: "WithCoordinator",
      raisedByUserId: "another-manager",
      decidedByUserId: null,
      enteredAt: AT.toISOString(),
    });
  });
});

describe("withdrawing an SPR", () => {
  it.each(["WithCoordinator", "WithApprovers", "Rejected"] as const)(
    "refuses a product manager who did not raise it, at %s",
    (status) => {
      const colleague = person("PRODUCT_MANAGER", "another-manager");
      const error = refusal(() =>
        machine.apply(
          snapshot(status),
          { type: "WITHDRAWN", reason: "Not needed" },
          colleague,
          AT,
        ),
      );
      expect(error.code).toBe("FORBIDDEN");
    },
  );
});

describe("the reason a person gives", () => {
  const withReason = (reason: string) =>
    [
      [snapshot("WithApprovers"), { type: "REJECTED", reason }, DECIDER],
      [snapshot("WithCoordinator"), { type: "WITHDRAWN", reason }, RAISER],
    ] as const;

  it("must be there to reject or to withdraw, and spaces are not one", () => {
    for (const blank of ["", "   "]) {
      for (const [state, command, actor] of withReason(blank)) {
        const error = refusal(() => machine.apply(state, command, actor, AT));
        expect(error.code).toBe("CONFLICT");
        expect(error.message).toContain("say why");
      }
    }
  });

  it("is kept in the event without the spaces around it", () => {
    for (const [state, command, actor] of withReason("  Wrong vendor ")) {
      expect(machine.apply(state, command, actor, AT).event.reason).toBe(
        "Wrong vendor",
      );
    }
  });
});

describe("who holds an SPR", () => {
  it.each([
    ["WithCoordinator", { step: "routed", role: "SUPPORT" }],
    ["WithApprovers", { step: "decided", role: "APPROVER" }],
    ["Approved", { step: "handed-back", role: "SUPPORT" }],
    ["Rejected", { step: "submitted", role: "PRODUCT_MANAGER" }],
    ["HandedBack", { step: "vendor-po-placed", role: "PRODUCT_MANAGER" }],
    ["Ordered", null],
    ["Withdrawn", null],
  ] as const)("at %s", (status, expected) => {
    expect(sprWaitingOnOf(snapshot(status))).toEqual(expected);
  });
});

describe("an SPR from raised to ordered", () => {
  it("goes through the coordinator twice and the approvers once", () => {
    const steps: readonly (readonly [SprCommand, OrderActor])[] = [
      [{ type: "ROUTED" }, COORDINATOR],
      [{ type: "APPROVED" }, DECIDER],
      [{ type: "HANDED_BACK" }, COORDINATOR],
      [{ type: "VENDOR_PO_PLACED" }, RAISER],
    ];
    let result = machine.start(RAISER, AT);
    const held = [result.waitingOn?.role];
    for (const [command, actor] of steps) {
      result = machine.apply(result.state, command, actor, AT);
      held.push(result.waitingOn?.role);
    }

    expect(result.state.status).toBe("Ordered");
    expect(held).toEqual([
      "SUPPORT",
      "APPROVER",
      "SUPPORT",
      "PRODUCT_MANAGER",
      undefined,
    ]);
  });
});
