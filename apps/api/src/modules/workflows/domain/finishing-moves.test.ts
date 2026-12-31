import type { Role } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { finishingMoves } from "./finishing-moves.js";
import {
  OrderStateMachine,
  type OrderActor,
  type OrderCommand,
  type OrderEvent,
  type OrderTransitionResult,
} from "./order-state-machine.js";
import type { RecordedMove } from "./recorded-move.js";
import { STARTER_SALES_STEPS } from "./sales-flow.js";

const DUE = "100.00";
const machine = new OrderStateMachine();

const by = (role: Role): OrderActor => ({
  kind: "user",
  userId: "user-1",
  name: `Test ${role}`,
  role,
});
const ORDERS: OrderActor = { kind: "system", name: "orders" };

const FIELDS: [OrderCommand, OrderActor] = [
  { type: "FIELDS_CONFIRMED", allFieldsConfirmed: true },
  by("SUPPORT"),
];
const checked = (stockCoversOrder: boolean): [OrderCommand, OrderActor] => [
  { type: "STOCK_CHECKED", stockCoversOrder },
  by("PRODUCT_MANAGER"),
];
const RAISED: [OrderCommand, OrderActor] = [
  { type: "SPR_RAISED" },
  by("PRODUCT_MANAGER"),
];
const APPROVED: [OrderCommand, OrderActor] = [
  { type: "SPR_APPROVED" },
  by("APPROVER"),
];
const PI: [OrderCommand, OrderActor] = [{ type: "PI_SENT" }, by("SUPPORT")];
const PAID: [OrderCommand, OrderActor] = [
  { type: "PAYMENT_CONFIRMED", paymentType: "prepayment", amount: DUE },
  by("FINANCE"),
];
const PACKED: [OrderCommand, OrderActor] = [
  { type: "PACKING_STARTED" },
  by("WAREHOUSE"),
];
const TO_THE_END: [OrderCommand, OrderActor][] = [
  [{ type: "INVOICED" }, by("SUPPORT")],
  [{ type: "RELEASED" }, by("WAREHOUSE")],
  [{ type: "SHIPPING_DETAILS_SENT" }, by("SUPPORT")],
  [{ type: "SHIPPING_DOCUMENTS_RECEIVED" }, by("LOGISTICS")],
];
const REVISED: [OrderCommand, OrderActor] = [
  {
    type: "PO_REVISED",
    poVersionNo: 2,
    total: "80.00",
    prepaymentDue: DUE,
  },
  ORDERS,
];
const undo = (
  type: OrderCommand["type"],
  role: Role,
): [OrderCommand, OrderActor] => [{ type } as OrderCommand, by(role)];

/** The order after each move, with every move up to there as the database gives them back. */
function walk(
  prepaymentDue: string | null,
  commands: readonly [OrderCommand, OrderActor][],
): { readonly at: OrderTransitionResult; readonly moves: RecordedMove[] }[] {
  let minute = 0;
  const now = () =>
    new Date(Date.parse("2026-11-05T02:00:00Z") + minute++ * 60_000);
  const recorded = ({ type, at, actor }: OrderEvent): RecordedMove => ({
    type,
    at,
    person: actor.kind === "user" ? actor.name : null,
    reason: null,
    data: {},
  });
  let at = machine.start(by("SUPPORT"), now(), { prepaymentDue });
  const moves = [recorded(at.event)];
  const seen = [{ at, moves: [...moves] }];
  for (const [command, actor] of commands) {
    at = machine.apply(at.state, command, actor, now());
    moves.push(recorded(at.event));
    seen.push({ at, moves: [...moves] });
  }
  return seen;
}

/** The steps before the one the machine waits on, in the order of the flow. */
function passedAt({ currentStep }: OrderTransitionResult): string[] {
  const keys = STARTER_SALES_STEPS.map((step) => step.key);
  return currentStep === null ? keys : keys.slice(0, keys.indexOf(currentStep));
}

const last = <T>(all: readonly T[]): T => {
  const one = all.at(-1);
  if (one === undefined) throw new Error("nothing there");
  return one;
};

describe("the move that finished each step (#803)", () => {
  /** What nobody does: the order's start brings the PO in, and these pass by. */
  it.each<[string, string | null, [OrderCommand, OrderActor][], string[]]>([
    [
      "with a prepayment",
      DUE,
      [FIELDS, checked(true), PI, PAID, PACKED, ...TO_THE_END],
      ["po-received", "spr-approval"],
    ],
    [
      "on credit terms",
      null,
      [FIELDS, checked(true), PI, PACKED, ...TO_THE_END],
      ["po-received", "spr-approval", "payment-confirmed"],
    ],
    [
      "with an SPR",
      DUE,
      [FIELDS, checked(false), RAISED, APPROVED, PI, PAID, PACKED],
      ["po-received"],
    ],
  ])(
    "agrees with the state machine all the way of an order %s",
    (_, due, commands, nobodys) => {
      const seen = walk(due, commands);
      for (const { at, moves } of seen) {
        const passed = passedAt(at).filter((key) => !nobodys.includes(key));
        expect(
          [...finishingMoves(moves).keys()].sort(),
          `at ${at.state.status}`,
        ).toEqual(passed.sort());
      }
      expect(seen).toHaveLength(commands.length + 1);
    },
  );

  it("is the move itself, with its own moment and its own person", () => {
    const { moves } = last(walk(DUE, [FIELDS, checked(true), PI]));
    const finished = finishingMoves(moves);
    expect(
      [...finished].map(([key, { at, person }]) => [
        key,
        at.toISOString(),
        person,
      ]),
    ).toEqual([
      ["fields-confirmed", "2026-11-05T02:01:00.000Z", "Test SUPPORT"],
      ["stock-checked", "2026-11-05T02:02:00.000Z", "Test PRODUCT_MANAGER"],
      ["pi-sent", "2026-11-05T02:03:00.000Z", "Test SUPPORT"],
    ]);
  });

  const TO_PI = [FIELDS, checked(true)];
  it.each<
    [string, [OrderCommand, OrderActor][], [OrderCommand, OrderActor], string]
  >([
    [
      "stock-checked",
      [FIELDS, checked(true)],
      undo("STOCK_CHECK_UNDONE", "PRODUCT_MANAGER"),
      "STOCK_CHECKED",
    ],
    [
      "spr-approval",
      [FIELDS, checked(false), RAISED, APPROVED],
      undo("SPR_DECISION_UNDONE", "APPROVER"),
      "SPR_APPROVED",
    ],
    ["pi-sent", [...TO_PI, PI], undo("PI_SEND_UNDONE", "SUPPORT"), "PI_SENT"],
    [
      "payment-confirmed",
      [...TO_PI, PI, PAID],
      undo("PAYMENT_UNDONE", "FINANCE"),
      "PAYMENT_CONFIRMED",
    ],
    [
      "packed",
      [...TO_PI, PI, PAID, PACKED],
      undo("PACKING_UNDONE", "WAREHOUSE"),
      "PACKING_STARTED",
    ],
  ])(
    "is none for %s once its move was taken back, and the last one when it is done again",
    (step, way, taken, move) => {
      const again = last(way);
      const before = finishingMoves(last(walk(DUE, way)).moves);
      expect(before.get(step)?.type).toBe(move);

      const open = finishingMoves(last(walk(DUE, [...way, taken])).moves);
      expect(open.has(step)).toBe(false);
      // Nothing else is opened with it.
      expect(open.size).toBe(before.size - 1);

      const { at, moves } = last(walk(DUE, [...way, taken, again]));
      const redone = finishingMoves(moves).get(step);
      expect(redone?.type).toBe(move);
      expect(redone?.at).toEqual(at.event.at);
    },
  );

  it("opens the stock check and the approval on it when the PO is revised, and nothing before", () => {
    const way = [FIELDS, checked(false), RAISED, APPROVED];
    const { moves } = last(walk(DUE, [...way, REVISED]));
    expect([...finishingMoves(moves).keys()]).toEqual(["fields-confirmed"]);
    // The new check covers the order, so nobody approves anything for it.
    const after = last(walk(DUE, [...way, REVISED, checked(true)])).moves;
    expect([...finishingMoves(after).keys()].sort()).toEqual([
      "fields-confirmed",
      "stock-checked",
    ]);
  });

  it("is none for an order that nobody has moved", () => {
    expect(finishingMoves([]).size).toBe(0);
    expect(finishingMoves(last(walk(DUE, [])).moves).size).toBe(0);
  });
});
