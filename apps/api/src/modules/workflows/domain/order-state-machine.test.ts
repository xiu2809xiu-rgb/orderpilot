import {
  ORDER_STATUSES,
  ROLES,
  type OrderStatus,
  type Role,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../../common/domain-error.js";
import { STARTER_SALES_STEPS } from "./sales-flow.js";
import {
  actorLabelOf,
  currentStepOf,
  DEFAULT_ORDER_FLOW_RULES,
  goodsLeftOf,
  holdKeyOf,
  navisionStatusOf,
  TRANSITION_EVENTS,
  waitingOnOf,
  OrderStateMachine,
  type GoodsLeft,
  type OrderActor,
  type OrderCommand,
  type OrderSnapshot,
} from "./order-state-machine.js";

const AT = new Date("2026-11-05T02:00:00.000Z");

const machine = new OrderStateMachine();
/** With the sales approval on, which is off by default (#251, point 9). */
const SALES_MACHINE = new OrderStateMachine({
  ...DEFAULT_ORDER_FLOW_RULES,
  salesApprovalRequired: true,
});

function person(role: Role): OrderActor {
  return { kind: "user", userId: "user-1", name: `Test ${role}`, role };
}

const SYSTEM: OrderActor = { kind: "system", name: "checks" };

function snapshot(
  status: OrderStatus,
  changes: Partial<OrderSnapshot> = {},
): OrderSnapshot {
  return {
    status,
    prepaymentDue: "100.00",
    stockCoversOrder: true,
    holds: status === "OnHold" ? ["check"] : [],
    resumeTo: status === "OnHold" ? "Packing" : null,
    enteredAt: "2026-11-01T00:00:00.000Z",
    ...changes,
  };
}

interface CommandCase {
  readonly command: OrderCommand;
  readonly actor: OrderActor;
  readonly facts?: Partial<OrderSnapshot>;
  /** Every status the event is legal from, with the status it leads to. */
  readonly legal: Partial<Record<OrderStatus, OrderStatus>>;
  /** A machine with other rules, for an event only some rules allow. */
  readonly machine?: OrderStateMachine;
}

// Written out by hand, not read from the machine's table: a test that derived
// this list from the table would pass whatever the table said.
const CASES: readonly CommandCase[] = [
  {
    command: { type: "FIELDS_CONFIRMED", allFieldsConfirmed: true },
    actor: person("SUPPORT"),
    legal: { Received: "Confirmed" },
  },
  {
    command: { type: "STOCK_CHECKED", stockCoversOrder: true },
    actor: person("PRODUCT_MANAGER"),
    legal: { Confirmed: "StockChecked" },
  },
  {
    command: { type: "STOCK_CHECK_UNDONE" },
    actor: person("PRODUCT_MANAGER"),
    legal: { StockChecked: "Confirmed" },
  },
  {
    command: {
      type: "PO_REVISED",
      poVersionNo: 2,
      total: "500.00",
      prepaymentDue: "250.00",
    },
    actor: { kind: "system", name: "order-handoff" },
    legal: {
      Confirmed: "Confirmed",
      StockChecked: "Confirmed",
      AwaitingSpr: "Confirmed",
      SprApproved: "Confirmed",
    },
  },
  {
    command: { type: "SPR_RAISED" },
    actor: person("PRODUCT_MANAGER"),
    legal: { StockChecked: "AwaitingSpr" },
  },
  {
    command: { type: "SPR_RAISE_WITHDRAWN" },
    actor: person("PRODUCT_MANAGER"),
    legal: { AwaitingSpr: "StockChecked" },
  },
  {
    command: { type: "SPR_APPROVED" },
    actor: person("APPROVER"),
    legal: { AwaitingSpr: "SprApproved" },
  },
  {
    command: { type: "SPR_REJECTED", reason: "The unit cost looks wrong" },
    actor: person("APPROVER"),
    legal: { AwaitingSpr: "StockChecked" },
  },
  {
    command: { type: "SPR_DECISION_UNDONE" },
    actor: person("APPROVER"),
    // Back at the stock check, only a short order's rejected SPR is undone.
    facts: { stockCoversOrder: false, sprRaised: true },
    legal: { SprApproved: "AwaitingSpr", StockChecked: "AwaitingSpr" },
  },
  {
    command: { type: "SALES_APPROVED", byUserId: "user-1" },
    actor: person("APPROVER"),
    machine: SALES_MACHINE,
    legal: { StockChecked: "StockChecked", SprApproved: "SprApproved" },
  },
  {
    command: { type: "SALES_APPROVAL_UNDONE" },
    actor: person("APPROVER"),
    machine: SALES_MACHINE,
    facts: { salesApproved: true, salesApprovedByUserId: "user-1" },
    legal: { StockChecked: "StockChecked", SprApproved: "SprApproved" },
  },
  {
    command: { type: "PI_SENT" },
    actor: person("SUPPORT"),
    legal: { StockChecked: "AwaitingPayment", SprApproved: "AwaitingPayment" },
  },
  {
    command: {
      type: "PAYMENT_CONFIRMED",
      paymentType: "prepayment",
      amount: "100.00",
    },
    actor: person("FINANCE"),
    legal: { AwaitingPayment: "Paid" },
  },
  {
    command: { type: "PI_SEND_UNDONE" },
    actor: person("SUPPORT"),
    legal: { AwaitingPayment: "StockChecked" },
  },
  {
    command: { type: "PAYMENT_UNDONE" },
    actor: person("FINANCE"),
    legal: { Paid: "AwaitingPayment" },
  },
  {
    command: { type: "PACKING_STARTED" },
    actor: person("WAREHOUSE"),
    facts: { prepaymentDue: null },
    legal: { AwaitingPayment: "Packing", Paid: "Packing" },
  },
  {
    command: { type: "PACKING_UNDONE" },
    actor: person("WAREHOUSE"),
    legal: { Packing: "Paid" },
  },
  {
    command: { type: "INVOICED" },
    actor: person("SUPPORT"),
    legal: { Packing: "Invoiced" },
  },
  {
    command: { type: "RELEASED" },
    actor: person("WAREHOUSE"),
    legal: { Invoiced: "Released" },
  },
  {
    command: { type: "SHIPPING_DETAILS_SENT" },
    actor: person("SUPPORT"),
    legal: { Released: "AwaitingShippingDocuments" },
  },
  {
    command: { type: "SHIPPING_DOCUMENTS_RECEIVED" },
    actor: person("LOGISTICS"),
    legal: { AwaitingShippingDocuments: "Closed" },
  },
  {
    command: {
      type: "HOLD_RAISED",
      source: "payment",
      reason: "The bank details changed",
    },
    actor: SYSTEM,
    legal: {
      Received: "OnHold",
      Confirmed: "OnHold",
      StockChecked: "OnHold",
      AwaitingSpr: "OnHold",
      SprApproved: "OnHold",
      AwaitingPayment: "OnHold",
      Paid: "OnHold",
      Packing: "OnHold",
      Invoiced: "OnHold",
      Released: "OnHold",
      AwaitingShippingDocuments: "OnHold",
      OnHold: "OnHold",
    },
  },
  {
    command: { type: "HOLD_CLEARED", source: "check" },
    actor: SYSTEM,
    legal: { OnHold: "Packing" },
  },
  {
    command: { type: "CANCELLED", reason: "The customer withdrew the PO" },
    actor: person("SUPPORT"),
    legal: {
      Received: "Cancelled",
      Confirmed: "Cancelled",
      StockChecked: "Cancelled",
      AwaitingSpr: "Cancelled",
      SprApproved: "Cancelled",
      AwaitingPayment: "Cancelled",
      Paid: "Cancelled",
      Packing: "Cancelled",
      Invoiced: "Cancelled",
      OnHold: "Cancelled",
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

/** Freezes the state, so a change to it throws instead of passing quietly. */
function frozen(state: OrderSnapshot): OrderSnapshot {
  Object.freeze(state.holds);
  return Object.freeze(state);
}

describe("every status against every event", () => {
  const every = CASES.flatMap((c) =>
    ORDER_STATUSES.map((status) => ({ ...c, status })),
  );

  it.each(every)(
    "$command.type from $status does what the list says",
    ({ command, actor, facts, legal, status, machine: own }) => {
      const state = frozen(snapshot(status, facts));
      const to = legal[status];
      const m = own ?? machine;

      if (to) {
        const result = m.apply(state, command, actor, AT);
        expect(result.state.status).toBe(to);
        expect(result.event).toMatchObject({
          type: command.type,
          from: status,
          to,
          actor,
          at: AT,
        });
      } else {
        const error = refusal(() => m.apply(state, command, actor, AT));
        expect(error.code).toBe("CONFLICT");
        expect(error.httpStatus).toBe(409);
        expect(error.message).toContain(status);
      }
    },
  );

  it("lists a case for every event the machine has, so a new one cannot go untested", () => {
    expect(new Set(CASES.map((c) => c.command.type))).toEqual(
      new Set(TRANSITION_EVENTS),
    );
  });

  it("covers every status and every event in the machine", () => {
    expect(ORDER_STATUSES).toHaveLength(14);
    expect(every).toHaveLength(14 * 24);
  });
});

describe("who may make each transition", () => {
  const firstLegal = (c: CommandCase): OrderStatus =>
    Object.keys(c.legal)[0] as OrderStatus;

  // Who may decide an SPR reaches beyond one role, so area 4's policy says, not the table.
  const BY_POLICY = [
    "SPR_APPROVED",
    "SPR_REJECTED",
    "SPR_DECISION_UNDONE",
    "SALES_APPROVED",
    "SALES_APPROVAL_UNDONE",
  ];

  it.each(BY_POLICY)(
    "lets any person try %s, for the policy to judge",
    (type) => {
      const c = CASES.find((entry) => entry.command.type === type);
      if (!c) throw new Error(type);
      for (const role of ROLES) {
        expect(() =>
          (c.machine ?? machine).apply(
            snapshot(firstLegal(c), c.facts),
            c.command,
            person(role),
            AT,
          ),
        ).not.toThrow();
      }
    },
  );

  const wrongPeople = CASES.filter(
    (c) => !BY_POLICY.includes(c.command.type),
  ).flatMap((c) =>
    ROLES.filter(
      (role) => c.actor.kind !== "user" || role !== c.actor.role,
    ).map((role) => ({ ...c, role })),
  );

  it.each(wrongPeople)(
    "refuses $command.type by $role",
    ({ command, facts, role, ...c }) => {
      const state = snapshot(firstLegal({ command, facts, ...c }), facts);
      const error = refusal(() =>
        (c.machine ?? machine).apply(state, command, person(role), AT),
      );
      expect(error.code).toBe("FORBIDDEN");
    },
  );

  it.each(CASES.filter((c) => c.actor.kind === "user"))(
    "refuses $command.type by the system, because a person must do it",
    (c) => {
      const state = snapshot(firstLegal(c), c.facts);
      const error = refusal(() =>
        (c.machine ?? machine).apply(state, c.command, SYSTEM, AT),
      );
      expect(error.code).toBe("FORBIDDEN");
    },
  );

  it("says no by role before it says anything about the order's status", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("Closed"),
        { type: "RELEASED" },
        person("APPROVER"),
        AT,
      ),
    );
    expect(error.code).toBe("FORBIDDEN");
    expect(error.message).not.toContain("Closed");
  });
});

describe("order transitions (the state machine)", () => {
  it("starts an order at Received, recording what prepayment is due", () => {
    const { state, event } = machine.start(person("SUPPORT"), AT, {
      prepaymentDue: "500.00",
    });

    expect(state).toEqual({
      status: "Received",
      prepaymentDue: "500.00",
      stockCoversOrder: null,
      holds: [],
      resumeTo: null,
      enteredAt: AT.toISOString(),
      // The person who starts it raised it (#251, point 9).
      raisedByUserId: "user-1",
    });
    expect(event).toEqual({
      type: "ORDER_STARTED",
      from: null,
      to: "Received",
      actor: person("SUPPORT"),
      at: AT,
      reason: null,
      data: { prepaymentDue: "500.00" },
    });
  });

  it("moves an order from PO received to fields confirmed only when the fields are confirmed", () => {
    const state = snapshot("Received");
    const error = refusal(() =>
      machine.apply(
        state,
        { type: "FIELDS_CONFIRMED", allFieldsConfirmed: false },
        person("SUPPORT"),
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");

    const { state: next } = machine.apply(
      state,
      { type: "FIELDS_CONFIRMED", allFieldsConfirmed: true },
      person("SUPPORT"),
      AT,
    );
    expect(next.status).toBe("Confirmed");
  });

  it("refuses a transition that skips a required step", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("Received"),
        { type: "PI_SENT" },
        person("SUPPORT"),
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("refuses a transition out of a closed order", () => {
    for (const c of CASES) {
      const error = refusal(() =>
        (c.machine ?? machine).apply(
          snapshot("Closed"),
          c.command,
          c.actor,
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    }
  });

  it("refuses a transition out of a cancelled order", () => {
    for (const c of CASES) {
      const error = refusal(() =>
        (c.machine ?? machine).apply(
          snapshot("Cancelled"),
          c.command,
          c.actor,
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    }
  });

  it("skips the SPR approval step when the stock covers the order", () => {
    const { state } = machine.apply(
      snapshot("Confirmed", { stockCoversOrder: null }),
      { type: "STOCK_CHECKED", stockCoversOrder: true },
      person("PRODUCT_MANAGER"),
      AT,
    );
    expect(state.stockCoversOrder).toBe(true);

    const { state: sent } = machine.apply(
      state,
      { type: "PI_SENT" },
      person("SUPPORT"),
      AT,
    );
    expect(sent.status).toBe("AwaitingPayment");
  });

  it("refuses to send the PI on a shortfall until an SPR is approved", () => {
    const { state } = machine.apply(
      snapshot("Confirmed", { stockCoversOrder: null }),
      { type: "STOCK_CHECKED", stockCoversOrder: false },
      person("PRODUCT_MANAGER"),
      AT,
    );

    const error = refusal(() =>
      machine.apply(state, { type: "PI_SENT" }, person("SUPPORT"), AT),
    );
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toContain("SPR");

    const { state: raised } = machine.apply(
      state,
      { type: "SPR_RAISED" },
      person("PRODUCT_MANAGER"),
      AT,
    );
    const { state: approved } = machine.apply(
      raised,
      { type: "SPR_APPROVED" },
      person("APPROVER"),
      AT,
    );
    const { state: sent } = machine.apply(
      approved,
      { type: "PI_SENT" },
      person("SUPPORT"),
      AT,
    );
    expect(sent.status).toBe("AwaitingPayment");
  });

  it("lets a person raise an SPR even when the stock covers the order, since the trigger is still open (A-21)", () => {
    const { state } = machine.apply(
      snapshot("StockChecked", { stockCoversOrder: true }),
      { type: "SPR_RAISED" },
      person("PRODUCT_MANAGER"),
      AT,
    );
    expect(state.status).toBe("AwaitingSpr");
  });

  it("lets configuration turn the SPR requirement off, since the rule is still open (A-21)", () => {
    const relaxed = new OrderStateMachine({
      ...DEFAULT_ORDER_FLOW_RULES,
      sprRequiredOnShortfall: false,
    });
    const { state } = relaxed.apply(
      snapshot("StockChecked", { stockCoversOrder: false }),
      { type: "PI_SENT" },
      person("SUPPORT"),
      AT,
    );
    expect(state.status).toBe("AwaitingPayment");
  });

  it("walks a whole order from the PO to closed, with one event per step", () => {
    const support = person("SUPPORT");
    const pm = person("PRODUCT_MANAGER");
    const warehouse = person("WAREHOUSE");
    const steps: readonly [OrderCommand, OrderActor, OrderStatus][] = [
      [
        { type: "FIELDS_CONFIRMED", allFieldsConfirmed: true },
        support,
        "Confirmed",
      ],
      [{ type: "STOCK_CHECKED", stockCoversOrder: false }, pm, "StockChecked"],
      [{ type: "SPR_RAISED" }, pm, "AwaitingSpr"],
      [{ type: "SPR_APPROVED" }, person("APPROVER"), "SprApproved"],
      [{ type: "PI_SENT" }, support, "AwaitingPayment"],
      [
        {
          type: "PAYMENT_CONFIRMED",
          paymentType: "prepayment",
          amount: "500.00",
        },
        person("FINANCE"),
        "Paid",
      ],
      [{ type: "PACKING_STARTED" }, warehouse, "Packing"],
      [{ type: "INVOICED" }, support, "Invoiced"],
      [{ type: "RELEASED" }, warehouse, "Released"],
      [{ type: "SHIPPING_DETAILS_SENT" }, support, "AwaitingShippingDocuments"],
      [{ type: "SHIPPING_DOCUMENTS_RECEIVED" }, person("LOGISTICS"), "Closed"],
    ];

    let { state } = machine.start(support, AT, { prepaymentDue: "500.00" });
    for (const [command, actor, to] of steps) {
      const before = state.status;
      const result = machine.apply(state, command, actor, AT);
      expect(result.event).toMatchObject({ from: before, to, actor, at: AT });
      state = result.state;
      expect(state.status).toBe(to);
    }
  });

  it("never changes the state it is given", () => {
    const state = frozen(snapshot("AwaitingSpr"));
    const before = structuredClone(state);

    machine.apply(state, { type: "SPR_APPROVED" }, person("APPROVER"), AT);
    machine.apply(
      state,
      { type: "HOLD_RAISED", source: "check", reason: "Quantity differs" },
      SYSTEM,
      AT,
    );
    machine.apply(
      state,
      { type: "CANCELLED", reason: "Withdrawn" },
      person("SUPPORT"),
      AT,
    );

    expect(state).toEqual(before);
  });
});

describe("rejecting an SPR", () => {
  it("returns the order to StockChecked, with the reason on the event", () => {
    const { state, event } = machine.apply(
      snapshot("AwaitingSpr", { stockCoversOrder: false }),
      { type: "SPR_REJECTED", reason: "  The unit cost looks wrong  " },
      person("APPROVER"),
      AT,
    );

    expect(state.status).toBe("StockChecked");
    expect(event).toMatchObject({
      type: "SPR_REJECTED",
      from: "AwaitingSpr",
      to: "StockChecked",
      reason: "The unit cost looks wrong",
    });
  });

  it("refuses a rejection without a reason", () => {
    for (const reason of ["", "   "]) {
      const error = refusal(() =>
        machine.apply(
          snapshot("AwaitingSpr"),
          { type: "SPR_REJECTED", reason },
          person("APPROVER"),
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    }
  });

  it("still blocks the PI after a rejection on a shortfall, so a corrected SPR must be raised and approved", () => {
    const { state } = machine.apply(
      snapshot("AwaitingSpr", { stockCoversOrder: false }),
      { type: "SPR_REJECTED", reason: "Wrong vendor" },
      person("APPROVER"),
      AT,
    );

    const error = refusal(() =>
      machine.apply(state, { type: "PI_SENT" }, person("SUPPORT"), AT),
    );
    expect(error.code).toBe("CONFLICT");

    const { state: again } = machine.apply(
      state,
      { type: "SPR_RAISED" },
      person("PRODUCT_MANAGER"),
      AT,
    );
    expect(again.status).toBe("AwaitingSpr");
  });
});

describe("the payment gate", () => {
  const finance = person("FINANCE");

  it("holds a prepayment order until a prepayment confirmation covers the amount due", () => {
    const state = snapshot("AwaitingPayment", { prepaymentDue: "100.00" });

    const short = refusal(() =>
      machine.apply(
        state,
        {
          type: "PAYMENT_CONFIRMED",
          paymentType: "prepayment",
          amount: "99.99",
        },
        finance,
        AT,
      ),
    );
    expect(short.code).toBe("CONFLICT");

    const packing = refusal(() =>
      machine.apply(
        state,
        { type: "PACKING_STARTED" },
        person("WAREHOUSE"),
        AT,
      ),
    );
    expect(packing.code).toBe("CONFLICT");
    expect(packing.message).toContain("prepayment");
  });

  it("does not release the order on a balance or deposit payment type", () => {
    const state = snapshot("AwaitingPayment", { prepaymentDue: "100.00" });
    for (const paymentType of ["balance", "deposit"] as const) {
      const error = refusal(() =>
        machine.apply(
          state,
          { type: "PAYMENT_CONFIRMED", paymentType, amount: "100.00" },
          finance,
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    }
  });

  it("releases the order on a full payment, which covers the prepayment too", () => {
    const { state } = machine.apply(
      snapshot("AwaitingPayment", { prepaymentDue: "100.00" }),
      {
        type: "PAYMENT_CONFIRMED",
        paymentType: "full-payment",
        amount: "400.00",
      },
      finance,
      AT,
    );
    expect(state.status).toBe("Paid");
  });

  it("releases the order when the prepayment is confirmed, and records who confirmed it", () => {
    const { state, event } = machine.apply(
      snapshot("AwaitingPayment", { prepaymentDue: "100.00" }),
      {
        type: "PAYMENT_CONFIRMED",
        paymentType: "prepayment",
        amount: "100.00",
      },
      finance,
      AT,
    );

    expect(state.status).toBe("Paid");
    expect(event).toMatchObject({
      actor: finance,
      at: AT,
      data: { paymentType: "prepayment", amount: "100.00" },
    });

    const { state: packing } = machine.apply(
      state,
      { type: "PACKING_STARTED" },
      person("WAREHOUSE"),
      AT,
    );
    expect(packing.status).toBe("Packing");
  });

  it("lets an order with no prepayment pass the gate", () => {
    const { state } = machine.apply(
      snapshot("AwaitingPayment", { prepaymentDue: null }),
      { type: "PACKING_STARTED" },
      person("WAREHOUSE"),
      AT,
    );
    expect(state.status).toBe("Packing");
  });

  it("refuses a payment confirmation when no prepayment is due, since there is no gate to open", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("AwaitingPayment", { prepaymentDue: null }),
        {
          type: "PAYMENT_CONFIRMED",
          paymentType: "prepayment",
          amount: "100.00",
        },
        finance,
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });
});

describe("the sales approval, off by default (#251, point 9)", () => {
  const approver = person("APPROVER");
  const ready = snapshot("StockChecked", { stockCoversOrder: true });

  it("asks for none while the rule is off: the PI goes, and an approval is refused", () => {
    expect(
      machine.apply(ready, { type: "PI_SENT" }, person("SUPPORT"), AT).state
        .status,
    ).toBe("AwaitingPayment");
    const error = refusal(() =>
      machine.apply(
        ready,
        { type: "SALES_APPROVED", byUserId: "a" },
        approver,
        AT,
      ),
    );
    expect(error.message).toContain("no sales approval is asked for");
  });

  it("holds the PI until an approver approves, and waits on the approvers meanwhile", () => {
    const blocked = refusal(() =>
      SALES_MACHINE.apply(ready, { type: "PI_SENT" }, person("SUPPORT"), AT),
    );
    expect(blocked.message).toContain("sales approval");
    expect(
      waitingOnOf(ready, {
        ...DEFAULT_ORDER_FLOW_RULES,
        salesApprovalRequired: true,
      }),
    ).toEqual({ step: "pi-sent", role: "APPROVER" });

    const approved = SALES_MACHINE.apply(
      ready,
      { type: "SALES_APPROVED", byUserId: "approver-1" },
      approver,
      AT,
    ).state;
    expect(approved).toMatchObject({
      status: "StockChecked",
      salesApproved: true,
      salesApprovedByUserId: "approver-1",
    });
    expect(
      SALES_MACHINE.apply(approved, { type: "PI_SENT" }, person("SUPPORT"), AT)
        .state.status,
    ).toBe("AwaitingPayment");
  });

  it("refuses a second approval, and undoing one takes its approver with it", () => {
    const approved = SALES_MACHINE.apply(
      ready,
      { type: "SALES_APPROVED", byUserId: "approver-1" },
      approver,
      AT,
    ).state;
    expect(
      refusal(() =>
        SALES_MACHINE.apply(
          approved,
          { type: "SALES_APPROVED", byUserId: "approver-2" },
          approver,
          AT,
        ),
      ).message,
    ).toContain("already approved");

    const undone = SALES_MACHINE.apply(
      approved,
      { type: "SALES_APPROVAL_UNDONE" },
      approver,
      AT,
    ).state;
    expect(undone.salesApproved).toBe(false);
    expect(undone.salesApprovedByUserId).toBeUndefined();
    expect(
      refusal(() =>
        SALES_MACHINE.apply(
          undone,
          { type: "SALES_APPROVAL_UNDONE" },
          approver,
          AT,
        ),
      ).message,
    ).toContain("no sales approval to undo");
  });

  it("records who raised the order, the person who starts it, and its total when given", () => {
    const started = machine.start(person("SUPPORT"), AT, {
      prepaymentDue: null,
      total: "1200.00",
    });
    expect(started.state).toMatchObject({
      raisedByUserId: "user-1",
      orderTotal: "1200.00",
    });
    expect(
      machine.start(SYSTEM, AT, { prepaymentDue: null }).state.raisedByUserId,
    ).toBeUndefined();
  });
});

describe("undoing a payment or the packing", () => {
  it("closes the gate again when Finance undoes the payment, and reopens it on a fresh confirmation", () => {
    const paid = snapshot("Paid", { prepaymentDue: "100.00" });

    const undone = machine.apply(
      paid,
      { type: "PAYMENT_UNDONE" },
      person("FINANCE"),
      AT,
    );

    expect(undone.state.status).toBe("AwaitingPayment");
    const packing = refusal(() =>
      machine.apply(
        undone.state,
        { type: "PACKING_STARTED" },
        person("WAREHOUSE"),
        AT,
      ),
    );
    expect(packing.message).toContain("prepayment");
  });

  it("refuses to take back a payment once the warehouse has started packing", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("Packing"),
        { type: "PAYMENT_UNDONE" },
        person("FINANCE"),
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("returns packing to Paid, or to waiting for payment when no prepayment was due", () => {
    const back = machine.apply(
      snapshot("Packing", { prepaymentDue: "100.00" }),
      { type: "PACKING_UNDONE" },
      person("WAREHOUSE"),
      AT,
    );
    expect(back.state.status).toBe("Paid");

    const noPrepayment = machine.apply(
      snapshot("Packing", { prepaymentDue: null }),
      { type: "PACKING_UNDONE" },
      person("WAREHOUSE"),
      AT,
    );
    expect(noPrepayment.state.status).toBe("AwaitingPayment");
  });

  it("takes a PI back to where it was sent from: the stock check, or the approved SPR of a short order", () => {
    const covered = machine.apply(
      snapshot("AwaitingPayment", { stockCoversOrder: true }),
      { type: "PI_SEND_UNDONE" },
      person("SUPPORT"),
      AT,
    );
    expect(covered.state.status).toBe("StockChecked");

    const short = machine.apply(
      snapshot("AwaitingPayment", { stockCoversOrder: false }),
      { type: "PI_SEND_UNDONE" },
      person("SUPPORT"),
      AT,
    );
    expect(short.state.status).toBe("SprApproved");
  });
});

describe("holds", () => {
  const failed: OrderCommand = {
    type: "HOLD_RAISED",
    source: "check",
    reason: "The packing list quantity differs from the PO",
  };

  it("holds the order on a failed check, rather than moving it on, and keeps where it was", () => {
    const { state, event } = machine.apply(
      snapshot("Packing"),
      failed,
      SYSTEM,
      AT,
    );

    expect(state).toMatchObject({
      status: "OnHold",
      holds: ["check"],
      resumeTo: "Packing",
    });
    expect(event).toMatchObject({
      from: "Packing",
      to: "OnHold",
      reason: "The packing list quantity differs from the PO",
      data: { source: "check" },
    });
  });

  it("refuses every ordinary step while the order is on hold", () => {
    const state = snapshot("OnHold", { resumeTo: "Invoiced" });
    const error = refusal(() =>
      machine.apply(state, { type: "RELEASED" }, person("WAREHOUSE"), AT),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("returns to where it was when the hold clears", () => {
    const { state } = machine.apply(
      snapshot("OnHold", { holds: ["check"], resumeTo: "Invoiced" }),
      { type: "HOLD_CLEARED", source: "check" },
      SYSTEM,
      AT,
    );
    expect(state).toMatchObject({
      status: "Invoiced",
      holds: [],
      resumeTo: null,
    });
  });

  it("stays on hold until both a check hold and a payment hold have cleared", () => {
    const first = machine.apply(snapshot("Packing"), failed, SYSTEM, AT);
    const second = machine.apply(
      first.state,
      {
        type: "HOLD_RAISED",
        source: "payment",
        reason: "Bank details changed",
      },
      SYSTEM,
      AT,
    );
    expect(second.state).toMatchObject({
      status: "OnHold",
      holds: ["check", "payment"],
      resumeTo: "Packing",
    });

    const cleared = machine.apply(
      second.state,
      { type: "HOLD_CLEARED", source: "check" },
      SYSTEM,
      AT,
    );
    expect(cleared.state).toMatchObject({
      status: "OnHold",
      holds: ["payment"],
      resumeTo: "Packing",
    });

    const free = machine.apply(
      cleared.state,
      { type: "HOLD_CLEARED", source: "payment" },
      SYSTEM,
      AT,
    );
    expect(free.state).toMatchObject({
      status: "Packing",
      holds: [],
      resumeTo: null,
    });
  });

  it("refuses raising a hold the order already has, and clearing one it does not", () => {
    const state = snapshot("OnHold", { holds: ["check"] });

    expect(refusal(() => machine.apply(state, failed, SYSTEM, AT)).code).toBe(
      "CONFLICT",
    );
    expect(
      refusal(() =>
        machine.apply(
          state,
          { type: "HOLD_CLEARED", source: "payment" },
          SYSTEM,
          AT,
        ),
      ).code,
    ).toBe("CONFLICT");
  });

  it("refuses a hold without a reason", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("Packing"),
        { type: "HOLD_RAISED", source: "check", reason: "  " },
        SYSTEM,
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });
});

describe("cancelling", () => {
  const support = person("SUPPORT");

  it("cancels with a reason, and drops any holds", () => {
    const { state, event } = machine.apply(
      snapshot("OnHold", { resumeTo: "Packing" }),
      { type: "CANCELLED", reason: "The customer withdrew the PO" },
      support,
      AT,
    );
    expect(state).toMatchObject({
      status: "Cancelled",
      holds: [],
      resumeTo: null,
    });
    expect(event.reason).toBe("The customer withdrew the PO");
  });

  it("keeps where a short order stopped, and why, once it is cancelled", () => {
    const { state } = machine.apply(
      snapshot("OnHold", {
        resumeTo: "StockChecked",
        stockCoversOrder: false,
        holds: ["stock"],
      }),
      { type: "CANCELLED", reason: "  The customer will not revise the PO  " },
      support,
      AT,
    );
    expect(state.cancelled).toEqual({
      atStep: "stock-checked",
      reason: "The customer will not revise the PO",
    });
  });

  it("refuses to cancel without a reason", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("Packing"),
        { type: "CANCELLED", reason: " " },
        support,
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("cancels only an order held for short stock alone when the command says so (#616)", () => {
    const cancel = {
      type: "CANCELLED",
      reason: "The customer will not revise the PO",
      onlyIfHeldFor: "stock",
    } as const;
    const held = { resumeTo: "StockChecked", stockCoversOrder: false } as const;
    expect(
      machine.apply(
        snapshot("OnHold", { ...held, holds: ["stock"] }),
        cancel,
        support,
        AT,
      ).state.status,
    ).toBe("Cancelled");
    for (const state of [
      snapshot("Confirmed"),
      snapshot("StockChecked"),
      snapshot("OnHold", { ...held, holds: ["check:a"] }),
      snapshot("OnHold", { ...held, holds: ["stock", "payment"] }),
    ]) {
      const error = refusal(() => machine.apply(state, cancel, support, AT));
      expect(error.code, state.status).toBe("CONFLICT");
      expect(error.message).toContain("not held for short stock alone");
    }
  });

  it("refuses to cancel an order on hold whose goods have already gone", () => {
    for (const resumeTo of ["Released", "AwaitingShippingDocuments"] as const) {
      const error = refusal(() =>
        machine.apply(
          snapshot("OnHold", { resumeTo }),
          { type: "CANCELLED", reason: "Too late" },
          support,
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    }
  });
});

describe("Business Central's Sales Header Status, where the states meet it (an assumption to confirm)", () => {
  const expected: readonly [
    OrderStatus,
    ReturnType<typeof navisionStatusOf>,
  ][] = [
    ["Received", "Open"],
    ["Confirmed", "Open"],
    ["StockChecked", "Open"],
    ["AwaitingSpr", "Pending Approval"],
    ["SprApproved", "Open"],
    ["AwaitingPayment", "Pending Prepayment"],
    ["Paid", "Released"],
    ["Packing", "Released"],
    ["Invoiced", "Released"],
    ["Released", "Released"],
    ["AwaitingShippingDocuments", "Released"],
    ["Closed", null],
    ["Cancelled", null],
  ];

  it.each(expected)("maps %s to %s", (status, navision) => {
    expect(navisionStatusOf(snapshot(status))).toBe(navision);
  });

  it("lists every status but OnHold, which answers by where it will return to", () => {
    const listed = new Set(expected.map(([status]) => status));
    expect(ORDER_STATUSES.filter((s) => !listed.has(s))).toEqual(["OnHold"]);
  });

  it("shows Open while waiting for payment when no prepayment is due", () => {
    expect(
      navisionStatusOf(snapshot("AwaitingPayment", { prepaymentDue: null })),
    ).toBe("Open");
  });

  it("maps an order on hold by where it will return to", () => {
    expect(
      navisionStatusOf(snapshot("OnHold", { resumeTo: "AwaitingSpr" })),
    ).toBe("Pending Approval");
  });
});

describe("what is left to do with an order's goods (#738, #773)", () => {
  // To pack until the warehouse has packed them, to ship until the forwarder
  // has them, and nothing once the order is cancelled.
  const PACKED: readonly OrderStatus[] = ["Packing", "Invoiced"];
  const GONE: readonly OrderStatus[] = [
    "Released",
    "AwaitingShippingDocuments",
    "Closed",
    "Cancelled",
  ];

  it.each(ORDER_STATUSES.filter((status) => status !== "OnHold"))(
    "at %s",
    (status) => {
      expect(goodsLeftOf(snapshot(status))).toBe(
        GONE.includes(status)
          ? "none"
          : PACKED.includes(status)
            ? "to-ship"
            : "to-pack",
      );
    },
  );

  it.each<[OrderStatus | null, GoodsLeft]>([
    ["StockChecked", "to-pack"],
    ["Paid", "to-pack"],
    ["Packing", "to-ship"],
    ["Released", "none"],
    // One that does not say where it was held keeps its claim on the stock.
    [null, "to-pack"],
  ])("on hold, it is where it was held: at %s", (resumeTo, left) => {
    expect(goodsLeftOf(snapshot("OnHold", { resumeTo }))).toBe(left);
  });
});

describe("the step an order is on", () => {
  const known = new Set(STARTER_SALES_STEPS.map((step) => step.key));

  it.each([
    ["Received", "fields-confirmed"],
    ["Confirmed", "stock-checked"],
    ["StockChecked", "pi-sent"],
    ["AwaitingSpr", "spr-approval"],
    ["SprApproved", "pi-sent"],
    ["AwaitingPayment", "payment-confirmed"],
    ["Paid", "packed"],
    ["Packing", "invoiced"],
    ["Invoiced", "shipping-documents"],
    ["Released", "shipping-documents"],
    ["AwaitingShippingDocuments", "shipping-documents"],
  ] as const)("%s waits on %s, a step of the flow", (status, step) => {
    expect(currentStepOf(snapshot(status))).toBe(step);
    expect(known.has(step)).toBe(true);
  });

  it("is on no step once the order has finished", () => {
    expect(currentStepOf(snapshot("Closed"))).toBeNull();
    expect(currentStepOf(snapshot("Cancelled"))).toBeNull();
  });

  it("stays on the step it was held at", () => {
    expect(currentStepOf(snapshot("OnHold", { resumeTo: "AwaitingSpr" }))).toBe(
      "spr-approval",
    );
  });
});

describe("what an event records", () => {
  it.each([
    [
      "STOCK_CHECKED",
      snapshot("Confirmed"),
      { type: "STOCK_CHECKED", stockCoversOrder: false },
      person("PRODUCT_MANAGER"),
      null,
      { stockCoversOrder: "false" },
    ],
    [
      "PAYMENT_CONFIRMED",
      snapshot("AwaitingPayment"),
      {
        type: "PAYMENT_CONFIRMED",
        paymentType: "full-payment",
        amount: "400.00",
      },
      person("FINANCE"),
      null,
      { paymentType: "full-payment", amount: "400.00" },
    ],
    [
      "HOLD_RAISED",
      snapshot("Packing"),
      { type: "HOLD_RAISED", source: "payment", reason: "  Bank changed  " },
      SYSTEM,
      "Bank changed",
      { source: "payment" },
    ],
    [
      "HOLD_RAISED, for one rule",
      snapshot("Packing"),
      {
        type: "HOLD_RAISED",
        source: "check",
        ref: "packing-qty",
        reason: "Differs",
      },
      SYSTEM,
      "Differs",
      { source: "check", ref: "packing-qty" },
    ],
    [
      "HOLD_CLEARED",
      snapshot("OnHold"),
      { type: "HOLD_CLEARED", source: "check" },
      SYSTEM,
      null,
      { source: "check" },
    ],
    [
      "CANCELLED",
      snapshot("Packing"),
      { type: "CANCELLED", reason: "  Withdrawn  " },
      person("SUPPORT"),
      "Withdrawn",
      null,
    ],
    [
      "RELEASED",
      snapshot("Invoiced"),
      { type: "RELEASED" },
      person("WAREHOUSE"),
      null,
      null,
    ],
  ] as const)("%s", (_name, state, command, actor, reason, data) => {
    const { event } = machine.apply(state, command, actor, AT);
    expect(event.reason).toBe(reason);
    expect(event.data).toEqual(data);
  });
});

describe("starting an order", () => {
  it("lets Support or the system start one, and no other role", () => {
    expect(
      machine.start(person("SUPPORT"), AT, { prepaymentDue: null }).state
        .status,
    ).toBe("Received");
    expect(
      machine.start(SYSTEM, AT, { prepaymentDue: null }).event.data,
    ).toBeNull();

    for (const role of ROLES.filter((r) => r !== "SUPPORT")) {
      const error = refusal(() =>
        machine.start(person(role), AT, { prepaymentDue: null }),
      );
      expect(error.code).toBe("FORBIDDEN");
    }
  });

  it.each(["1,250.00", "abc", "", "0", "0.00", "-5"])(
    "refuses a prepayment due of %j, which would jam or open the gate later",
    (prepaymentDue) => {
      const error = refusal(() =>
        machine.start(person("SUPPORT"), AT, { prepaymentDue }),
      );
      expect(error.code).toBe("CONFLICT");
    },
  );
});

describe("a payment amount that is not a number", () => {
  it("is refused as a conflict, not thrown as a crash", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("AwaitingPayment"),
        { type: "PAYMENT_CONFIRMED", paymentType: "prepayment", amount: "abc" },
        person("FINANCE"),
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });
});

describe("holds for one rule each", () => {
  const raise = (ref: string): OrderCommand => ({
    type: "HOLD_RAISED",
    source: "check",
    ref,
    reason: `${ref} failed`,
  });

  it("stays held until every failing rule has passed", () => {
    let { state } = machine.apply(
      snapshot("Packing"),
      raise("packing-qty"),
      SYSTEM,
      AT,
    );
    ({ state } = machine.apply(state, raise("po-total"), SYSTEM, AT));
    expect(state.holds).toEqual(["check:packing-qty", "check:po-total"]);

    ({ state } = machine.apply(
      state,
      { type: "HOLD_CLEARED", source: "check", ref: "po-total" },
      SYSTEM,
      AT,
    ));
    expect(state).toMatchObject({
      status: "OnHold",
      holds: ["check:packing-qty"],
    });

    ({ state } = machine.apply(
      state,
      { type: "HOLD_CLEARED", source: "check", ref: "packing-qty" },
      SYSTEM,
      AT,
    ));
    expect(state).toMatchObject({ status: "Packing", holds: [] });
  });

  it("does not let one rule clear another rule's hold", () => {
    const error = refusal(() =>
      machine.apply(
        snapshot("OnHold", { holds: ["check:packing-qty"] }),
        { type: "HOLD_CLEARED", source: "check", ref: "po-total" },
        SYSTEM,
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("names a hold by its source alone when no rule is given", () => {
    expect(holdKeyOf({ source: "payment" })).toBe("payment");
    expect(holdKeyOf({ source: "check", ref: "po-total" })).toBe(
      "check:po-total",
    );
  });
});

describe("what an order waits on", () => {
  it("adds up: the role it names can really make the next move", () => {
    const moving = ORDER_STATUSES.filter(
      (s) => !["Closed", "Cancelled", "OnHold"].includes(s),
    );
    for (const status of moving) {
      const state = snapshot(status);
      const role = waitingOnOf(state)?.role;
      const move = CASES.find(
        (c) =>
          c.legal[status] && c.actor.kind === "user" && c.actor.role === role,
      );
      expect(move, status).toBeDefined();
      if (!move || !role) continue;
      expect(() =>
        machine.apply(state, move.command, person(role), AT),
      ).not.toThrow();
    }
  });

  it("waits on raising an SPR, not sending the PI, on a shortfall", () => {
    expect(
      waitingOnOf(snapshot("StockChecked", { stockCoversOrder: false })),
    ).toEqual({ step: "spr-approval", role: "PRODUCT_MANAGER" });
    expect(
      waitingOnOf(snapshot("StockChecked", { stockCoversOrder: false }), {
        ...DEFAULT_ORDER_FLOW_RULES,
        sprRequiredOnShortfall: false,
      }),
    ).toEqual({ step: "pi-sent", role: "SUPPORT" });
  });

  it("waits on packing, not Finance, when no prepayment is due", () => {
    expect(
      waitingOnOf(snapshot("AwaitingPayment", { prepaymentDue: null })),
    ).toEqual({ step: "packed", role: "WAREHOUSE" });
  });

  it("waits on nothing for a hold with nowhere to return to", () => {
    const state = snapshot("OnHold", { resumeTo: null });
    expect(waitingOnOf(state)).toBeNull();
    expect(navisionStatusOf(state)).toBeNull();
  });

  it("reports the step on each transition, with the machine's own rules", () => {
    const relaxed = new OrderStateMachine({
      ...DEFAULT_ORDER_FLOW_RULES,
      sprRequiredOnShortfall: false,
    });
    const command: OrderCommand = {
      type: "STOCK_CHECKED",
      stockCoversOrder: false,
    };
    const actor = person("PRODUCT_MANAGER");
    expect(
      machine.apply(snapshot("Confirmed"), command, actor, AT).currentStep,
    ).toBe("spr-approval");
    expect(
      relaxed.apply(snapshot("Confirmed"), command, actor, AT).currentStep,
    ).toBe("pi-sent");
  });
});

describe("when an order entered its status", () => {
  const OLD = "2026-11-01T00:00:00.000Z";

  it("moves when the status does", () => {
    const { state } = machine.apply(
      snapshot("Invoiced"),
      { type: "RELEASED" },
      person("WAREHOUSE"),
      AT,
    );
    expect(state.enteredAt).toBe(AT.toISOString());
  });

  it("stays put on a second hold, or on clearing one of two", () => {
    const held = snapshot("OnHold", { holds: ["check:a"] });
    const second = machine.apply(
      held,
      { type: "HOLD_RAISED", source: "check", ref: "b", reason: "Failed" },
      SYSTEM,
      AT,
    );
    expect(second.state.enteredAt).toBe(OLD);

    const partly = machine.apply(
      second.state,
      { type: "HOLD_CLEARED", source: "check", ref: "a" },
      SYSTEM,
      AT,
    );
    expect(partly.state.enteredAt).toBe(OLD);
  });
});

describe("an order submitted through the order form (#251, points 4 and 5)", () => {
  const HANDOFF: OrderActor = { kind: "system", name: "order-handoff" };

  it("starts with its fields confirmed, so the next step is the product manager's stock check", () => {
    const started = machine.start(HANDOFF, AT, {
      prepaymentDue: "300.00",
      total: "600.00",
      fieldsConfirmed: true,
      raisedByUserId: "pm-1",
      poVersionNo: 1,
    });
    expect(started.state).toMatchObject({
      status: "Confirmed",
      raisedByUserId: "pm-1",
      orderTotal: "600.00",
      poVersionNo: 1,
    });
    expect(started.event).toMatchObject({
      type: "ORDER_STARTED",
      from: null,
      to: "Confirmed",
      data: { prepaymentDue: "300.00", fields: "order-form" },
    });
    expect(waitingOnOf(started.state)).toEqual({
      step: "stock-checked",
      role: "PRODUCT_MANAGER",
    });
  });

  it("takes the person who raised it from the actor when a person starts it, never from the facts", () => {
    const started = machine.start(person("SUPPORT"), AT, {
      prepaymentDue: null,
      raisedByUserId: "someone-else",
    });
    expect(started.state.raisedByUserId).toBe("user-1");
  });

  it("refuses a PO version number below 1 at the start", () => {
    const error = refusal(() =>
      machine.start(HANDOFF, AT, { prepaymentDue: null, poVersionNo: 0 }),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("undoes a stock check back to Confirmed, forgetting its answer", () => {
    const { state, currentStep } = machine.apply(
      snapshot("StockChecked", { stockCoversOrder: false }),
      { type: "STOCK_CHECK_UNDONE" },
      person("PRODUCT_MANAGER"),
      AT,
    );
    expect(state).toMatchObject({
      status: "Confirmed",
      stockCoversOrder: null,
    });
    expect(currentStep).toBe("stock-checked");
  });

  it("refuses to undo a stock check once a sales approval was given on it", () => {
    const error = refusal(() =>
      SALES_MACHINE.apply(
        snapshot("StockChecked", { salesApproved: true }),
        { type: "STOCK_CHECK_UNDONE" },
        person("PRODUCT_MANAGER"),
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toContain("sales approval");
  });

  it("sends a revised PO back to the stock check with its new figures, and drops the old answers", () => {
    const { state, event, currentStep } = SALES_MACHINE.apply(
      snapshot("SprApproved", {
        stockCoversOrder: false,
        orderTotal: "600.00",
        poVersionNo: 1,
        salesApproved: true,
        salesApprovedByUserId: "approver-1",
      }),
      {
        type: "PO_REVISED",
        poVersionNo: 2,
        total: "400.00",
        prepaymentDue: "200.00",
      },
      HANDOFF,
      AT,
    );
    expect(state).toMatchObject({
      status: "Confirmed",
      stockCoversOrder: null,
      prepaymentDue: "200.00",
      orderTotal: "400.00",
      poVersionNo: 2,
      salesApproved: false,
    });
    expect(state.salesApprovedByUserId).toBeUndefined();
    expect(event.data).toEqual({
      poVersionNo: "2",
      supersedesPoVersionNo: "1",
    });
    expect(currentStep).toBe("stock-checked");
  });

  it("counts an order that never recorded its PO version as version 1", () => {
    const { event } = machine.apply(
      snapshot("Confirmed"),
      {
        type: "PO_REVISED",
        poVersionNo: 2,
        total: "1.00",
        prepaymentDue: null,
      },
      HANDOFF,
      AT,
    );
    expect(event.data).toMatchObject({ supersedesPoVersionNo: "1" });
  });

  it.each([1, 2])(
    "refuses PO version %i on an order already at version 2, since only a newer one revises it",
    (poVersionNo) => {
      const error = refusal(() =>
        machine.apply(
          snapshot("StockChecked", { poVersionNo: 2 }),
          {
            type: "PO_REVISED",
            poVersionNo,
            total: "1.00",
            prepaymentDue: null,
          },
          HANDOFF,
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    },
  );

  it.each(["0", "-5.00", "abc"])(
    "refuses a revised prepayment due of %s, which would jam the gate",
    (prepaymentDue) => {
      const error = refusal(() =>
        machine.apply(
          snapshot("Confirmed"),
          { type: "PO_REVISED", poVersionNo: 2, total: "1.00", prepaymentDue },
          HANDOFF,
          AT,
        ),
      );
      expect(error.code).toBe("CONFLICT");
    },
  );
});

describe("the short-stock hold (#251, point 4)", () => {
  const HANDOFF: OrderActor = { kind: "system", name: "order-handoff" };
  const STOCK_HOLD = {
    type: "HOLD_RAISED",
    source: "stock",
    reason: "The stock does not cover the order",
  } as const;
  const held = (holds: readonly string[] = ["stock"]): OrderSnapshot =>
    snapshot("OnHold", {
      stockCoversOrder: false,
      holds,
      resumeTo: "StockChecked",
    });

  it("holds a short order for the customer's revised PO, and Support has it", () => {
    const { state } = machine.apply(
      snapshot("StockChecked", { stockCoversOrder: false }),
      STOCK_HOLD,
      SYSTEM,
      AT,
    );
    expect(state).toMatchObject({
      status: "OnHold",
      holds: ["stock"],
      resumeTo: "StockChecked",
    });
    expect(waitingOnOf(state)).toEqual({
      step: "stock-checked",
      role: "SUPPORT",
    });
  });

  it("clears the hold on a revised PO and goes back to the stock check", () => {
    const { state, currentStep } = machine.apply(
      held(),
      {
        type: "PO_REVISED",
        poVersionNo: 2,
        total: "80.00",
        prepaymentDue: null,
      },
      HANDOFF,
      AT,
    );
    expect(state).toMatchObject({
      status: "Confirmed",
      holds: [],
      resumeTo: null,
      stockCoversOrder: null,
      poVersionNo: 2,
    });
    expect(currentStep).toBe("stock-checked");
  });

  it("lifts the hold when the product manager undoes the stock check that raised it", () => {
    const { state } = machine.apply(
      held(),
      { type: "STOCK_CHECK_UNDONE" },
      person("PRODUCT_MANAGER"),
      AT,
    );
    expect(state).toMatchObject({
      status: "Confirmed",
      holds: [],
      resumeTo: null,
      stockCoversOrder: null,
    });
  });

  it.each([
    { type: "PO_REVISED", poVersionNo: 2, total: "80.00", prepaymentDue: null },
    { type: "STOCK_CHECK_UNDONE" },
  ] as const)(
    "refuses $type while a check or a payment also holds the order",
    (command) => {
      const actor =
        command.type === "PO_REVISED" ? HANDOFF : person("PRODUCT_MANAGER");
      const error = refusal(() =>
        machine.apply(held(["stock", "check:r1"]), command, actor, AT),
      );
      expect(error.code).toBe("CONFLICT");
    },
  );
});

describe("the review of the order handoff (#500)", () => {
  const pm = person("PRODUCT_MANAGER");
  const approver = person("APPROVER");
  const short = (): OrderSnapshot =>
    snapshot("StockChecked", { stockCoversOrder: false });

  /** A short order whose SPR was raised and then rejected, back at its stock check. */
  function rejected(): OrderSnapshot {
    const { state: raised } = machine.apply(
      short(),
      { type: "SPR_RAISED" },
      pm,
      AT,
    );
    return machine.apply(
      raised,
      { type: "SPR_REJECTED", reason: "The quantity is wrong" },
      approver,
      AT,
    ).state;
  }

  it("keeps the SPR on the order from its raise through its rejection", () => {
    const state = rejected();
    expect(state).toMatchObject({ status: "StockChecked", sprRaised: true });
  });

  it("refuses to undo the stock check once an SPR was raised on it", () => {
    const error = refusal(() =>
      machine.apply(rejected(), { type: "STOCK_CHECK_UNDONE" }, pm, AT),
    );
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toContain("an SPR was raised on this stock check");
  });

  it("lets the stock check be undone again once the raise is withdrawn", () => {
    const { state: raised } = machine.apply(
      short(),
      { type: "SPR_RAISED" },
      pm,
      AT,
    );
    const { state: withdrawn } = machine.apply(
      raised,
      { type: "SPR_RAISE_WITHDRAWN" },
      pm,
      AT,
    );
    expect(withdrawn.sprRaised).toBe(false);
    const { state } = machine.apply(
      withdrawn,
      { type: "STOCK_CHECK_UNDONE" },
      pm,
      AT,
    );
    expect(state.status).toBe("Confirmed");
  });

  it("undoes a rejection back to the approver", () => {
    const { state } = machine.apply(
      rejected(),
      { type: "SPR_DECISION_UNDONE" },
      approver,
      AT,
    );
    expect(state.status).toBe("AwaitingSpr");
  });

  it("never sends a covered order to an SPR by undoing a decision", () => {
    const covered = snapshot("StockChecked", { stockCoversOrder: true });
    const error = refusal(() =>
      machine.apply(covered, { type: "SPR_DECISION_UNDONE" }, approver, AT),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it("starts a revised PO's check with no SPR, so an old decision cannot come back", () => {
    const { state: revised } = machine.apply(
      rejected(),
      {
        type: "PO_REVISED",
        poVersionNo: 2,
        total: "80.00",
        prepaymentDue: null,
      },
      { kind: "system", name: "order handoff" },
      AT,
    );
    expect(revised.sprRaised).toBe(false);
    const { state: checkedShort } = machine.apply(
      revised,
      { type: "STOCK_CHECKED", stockCoversOrder: false },
      pm,
      AT,
    );
    const error = refusal(() =>
      machine.apply(
        checkedShort,
        { type: "SPR_DECISION_UNDONE" },
        approver,
        AT,
      ),
    );
    expect(error.code).toBe("CONFLICT");
  });

  it.each([
    ["stock", "check:r1"],
    ["check:r1", "stock"],
    ["stock", "payment"],
  ])(
    "waits on Support's revised PO whenever a stock hold is among the holds (%s, %s)",
    (...holds) => {
      const state = snapshot("OnHold", {
        stockCoversOrder: false,
        holds,
        resumeTo: "StockChecked",
      });
      const expected = { step: "stock-checked", role: "SUPPORT" };
      expect(waitingOnOf(state)).toEqual(expected);
      expect(
        waitingOnOf(state, {
          ...DEFAULT_ORDER_FLOW_RULES,
          sprRequiredOnShortfall: false,
        }),
      ).toEqual(expected);
    },
  );

  it("names the person a system actor acted for in the event's data", () => {
    const handoff: OrderActor = {
      kind: "system",
      name: "order handoff",
      onBehalfOf: { userId: "user-9", name: "Test Support" },
    };
    const started = machine.start(handoff, AT, {
      prepaymentDue: null,
      fieldsConfirmed: true,
    });
    expect(started.event.data).toEqual({
      fields: "order-form",
      onBehalfOfUserId: "user-9",
      onBehalfOfName: "Test Support",
    });
    const revised = machine.apply(
      started.state,
      {
        type: "PO_REVISED",
        poVersionNo: 2,
        total: "80.00",
        prepaymentDue: null,
      },
      handoff,
      AT,
    );
    expect(revised.event.data).toMatchObject({
      poVersionNo: "2",
      onBehalfOfUserId: "user-9",
      onBehalfOfName: "Test Support",
    });
    expect(actorLabelOf(handoff)).toBe("order handoff for Test Support");
  });

  it("adds no person for a person's own move, or a system acting for nobody", () => {
    expect(actorLabelOf(pm)).toBe(pm.name);
    const { event } = machine.apply(short(), { type: "SPR_RAISED" }, pm, AT);
    expect(event.data).toBeNull();
  });

  it("tells whether an actor may make a move at all, wherever the order is", () => {
    expect(machine.mayMake("STOCK_CHECKED", pm)).toBe(true);
    expect(machine.mayMake("STOCK_CHECKED", person("WAREHOUSE"))).toBe(false);
    expect(machine.mayMake("SPR_APPROVED", approver)).toBe(true);
    expect(machine.mayMake("PO_REVISED", SYSTEM)).toBe(true);
    expect(machine.mayMake("STOCK_CHECKED", SYSTEM)).toBe(false);
  });
});
