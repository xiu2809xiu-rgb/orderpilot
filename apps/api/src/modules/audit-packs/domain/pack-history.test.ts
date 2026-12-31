import type { OrderFlow, OrderTimelineEvent } from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { beforeAll, describe, expect, it } from "vitest";
import {
  RECORDED_MOVES,
  type RecordedMove,
} from "../../workflows/domain/recorded-move.js";
import type { OrderRecord } from "../../workflows/order-record-reader.js";
import { recordsOf } from "../testing/pack-kit.contract.js";
import { historyOf } from "./pack-history.js";

const dataset = createSyntheticDataset();
let paid: OrderRecord;

beforeAll(async () => {
  const [payment] = dataset.payments;
  if (!payment) throw new Error("The set has a payment");
  const record = await recordsOf(dataset)(payment.orderNo);
  if (record === null) throw new Error(`${payment.orderNo} has a workflow`);
  paid = record;
});

const said = (record: OrderRecord) =>
  historyOf(record).map(({ what, by }) => `${what} | ${by}`);

/** An order of which nothing is on record but what is given. */
function recordOf(
  given: Partial<Pick<OrderRecord, "before" | "moves">>,
  flow: Partial<OrderFlow> = {},
): OrderRecord {
  const nothingPaid = { ...paid.flow.payment, confirmations: [] };
  return {
    flow: { ...paid.flow, pi: null, payment: nothingPaid, ...flow },
    before: [],
    moves: [],
    ...given,
  };
}
const line = (
  summary: string,
  more: Partial<OrderTimelineEvent> = {},
): OrderTimelineEvent => ({
  id: "018f0000-0000-7000-8000-000000000001",
  at: "2026-10-05T02:00:00.000Z",
  kind: "step.completed",
  actor: { kind: "user", name: "Priya Nair" },
  summary,
  ...more,
});
const move = (
  type: RecordedMove["type"],
  more: Partial<RecordedMove> = {},
): RecordedMove => ({
  type,
  at: new Date("2026-10-06T02:00:00.000Z"),
  person: "Mei Tan",
  reason: null,
  data: {},
  ...more,
});

describe("a sample's own story", () => {
  it("has every step that was done, who did it, and each payment once with its figures", () => {
    const { confirmations } = paid.flow.payment;
    const [payment] = confirmations;
    if (!payment) throw new Error("It is paid");
    const steps = paid.before.filter(({ kind }) => kind === "step.completed");
    const history = said(paid);
    expect(history[0]).toMatch(/^PO \S+ received for \S+ \| OrderPilot$/);
    expect(history).toContain("Fields confirmed | Mei Tan");
    expect(
      history.filter((one) => one.includes("confirmed: USD")),
    ).toHaveLength(confirmations.length);
    expect(history.join("\n")).toContain(
      `reference ${payment.reference.value ?? ""}`,
    );
    expect(history.join("\n")).not.toContain("Step done");
    // The step says that it was confirmed, and the payment says it better.
    expect(history.some((one) => one.startsWith("Payment confirmed |"))).toBe(
      false,
    );
    expect(history.length).toBeGreaterThanOrEqual(steps.length);
  });

  it("says neither the figure nor the reference of a payment to a role that sees no price", async () => {
    const { payment, order } = paid.flow;
    const hidden = await recordsOf(dataset, "WAREHOUSE")(order.no);
    if (hidden === null) throw new Error("It has a workflow");
    const history = said(hidden).join("\n");
    expect(history).toContain("confirmed: Amount hidden, paid on ");
    expect(history).toContain("reference hidden");
    for (const { reference } of payment.confirmations) {
      expect(history).not.toContain(reference.value);
    }
    expect(history).not.toContain("USD");
  });

  it("leaves out what is not done and what was only a reminder", () => {
    const before = [
      line("Send the PI", { kind: "task.created" }),
      line("Reminder sent to Mei Tan", { kind: "reminder.sent" }),
      line("Step done: Packed"),
    ];
    expect(said(recordOf({ before }))).toEqual(["Packed | Priya Nair"]);
  });

  it("keeps the step of a payment that nothing else tells of", () => {
    const before = [line("Step done: Payment confirmed")];
    expect(said(recordOf({ before }))).toEqual([
      "Payment confirmed | Priya Nair",
    ]);
  });

  it("says what was done where the step's name does not, and keeps words it does not know", () => {
    const before = [
      line("Step done: SPR approval"),
      line("Step done: Pro forma invoice sent"),
      line("Step done: Shipping documents"),
      line("The PI was sent by post"),
    ];
    expect(said(recordOf({ before }))).toEqual([
      "SPR approved | Priya Nair",
      "Proforma invoice sent | Priya Nair",
      "Shipping documents received | Priya Nair",
      "The PI was sent by post | Priya Nair",
    ]);
  });
});

describe("what the workflow recorded", () => {
  it("goes on from a sample's story, each move with its own moment and its own person", () => {
    const history = historyOf(
      recordOf({
        before: [line("Step done: Fields confirmed")],
        moves: [
          move("STOCK_CHECKED", { data: { stockCoversOrder: "true" } }),
          move("PI_SENT", {
            at: new Date("2026-10-08T07:30:00.000Z"),
            person: "Daryl Foo",
          }),
        ],
      }),
    );
    expect(history).toEqual([
      {
        at: new Date("2026-10-05T02:00:00.000Z"),
        what: "Fields confirmed",
        by: "Priya Nair",
      },
      {
        at: new Date("2026-10-06T02:00:00.000Z"),
        what: "Stock checked: it covers the order",
        by: "Mei Tan",
      },
      {
        at: new Date("2026-10-08T07:30:00.000Z"),
        what: "Proforma invoice sent",
        by: "Daryl Foo",
      },
    ]);
  });

  it("is all there is of an order that was entered here", () => {
    const before = [
      line("PO PO-1 entered for SO-1", { kind: "order.received" }),
      line("Step done: Fields confirmed"),
    ];
    const moves = [move("ORDER_STARTED"), move("PACKING_STARTED")];
    expect(said(recordOf({ before, moves }))).toEqual([
      "Order submitted | Mei Tan",
      "Packed | Mei Tan",
    ]);
  });

  it("goes from the oldest to the newest, and keeps the order of what happened at one moment", () => {
    const at = new Date("2026-10-04T02:00:00.000Z");
    const record = recordOf({
      before: [line("Step done: Fields confirmed")],
      moves: [
        move("STOCK_CHECKED", { at, data: { stockCoversOrder: "false" } }),
        move("HOLD_RAISED", { at, person: null, reason: "Too few in stock" }),
      ],
    });
    expect(said(record)).toEqual([
      "Stock checked: it does not cover the order | Mei Tan",
      "Put on hold: Too few in stock | OrderPilot",
      "Fields confirmed | Priya Nair",
    ]);
  });

  it("has words of its own for every move there is", () => {
    const words = RECORDED_MOVES.map((type) =>
      said(recordOf({ moves: [move(type)] })).join(),
    );
    expect(new Set(words).size).toBe(RECORDED_MOVES.length);
    for (const one of words)
      expect(one).toMatch(/^[A-Z][A-Za-z :]+ \| Mei Tan$/);
  });

  it.each<[string, RecordedMove["type"], Partial<RecordedMove>]>([
    ["SPR rejected: Too many", "SPR_REJECTED", { reason: "Too many" }],
    [
      "Order cancelled: The customer bought elsewhere",
      "CANCELLED",
      { reason: "The customer bought elsewhere" },
    ],
    [
      "Revised PO taken over: version 3",
      "PO_REVISED",
      { data: { poVersionNo: "3" } },
    ],
  ])("says what belongs to a move: %s", (words, type, more) => {
    expect(said(recordOf({ moves: [move(type, more)] }))).toEqual([
      `${words} | Mei Tan`,
    ]);
  });

  it("names the proforma invoice that was sent, and says why one was reversed", () => {
    const pi = {
      recordNo: "PI-20261006-0001",
      issue: 2,
      sentAt: "2026-10-07T02:00:00.000Z",
      sentBy: "Daryl Foo",
      reversals: [
        {
          issue: 1,
          reason: "Wrong quantity on line 2",
          at: "2026-10-07T02:00:00.000Z",
          by: "Daryl Foo",
        },
      ],
      reissuable: false,
    };
    expect(said(recordOf({ moves: [move("PI_SENT")] }, { pi }))).toEqual([
      "Proforma invoice PI-20261006-0001 sent | Mei Tan",
      "Proforma invoice PI-20261006-0001, issue 1, reversed and sent again as issue 2: Wrong quantity on line 2 | Daryl Foo",
    ]);
  });

  it("says a payment once, and one that was taken back twice", () => {
    const { payment } = paid.flow;
    const [standing] = payment.confirmations;
    if (!standing) throw new Error("It is paid");
    const at = new Date(standing.confirmedAt);
    const later = new Date(at.getTime() + 60_000);
    const opened = move("PAYMENT_CONFIRMED", { at });
    // Something else at that very moment is another thing.
    const moves = [opened, move("HOLD_CLEARED", { at })];
    const confirmations = [standing];
    const once = said(
      recordOf({ moves }, { payment: { ...payment, confirmations } }),
    );
    expect(once).toEqual([
      "Hold lifted | Mei Tan",
      expect.stringContaining("confirmed: USD"),
    ]);

    const undone = move("PAYMENT_UNDONE", { at: later });
    expect(said(recordOf({ moves: [opened, undone] }))).toEqual([
      "Payment confirmed | Mei Tan",
      "Confirmation of the payment taken back | Mei Tan",
    ]);
  });
});
