import type { OrderStep, OrderTimelineEvent } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { ALL_DONE } from "../orders/orderRow";
import { entry, step } from "./orderPageTestKit";
import {
  finishedInRecord,
  openInRecord,
  positionInRecord,
  waitingInRecord,
} from "./recordPosition";

const at = (
  key: string,
  state: OrderStep["state"],
  ownerRole: OrderStep["ownerRole"] = "SUPPORT",
) => ({ key, state, ownerRole });

describe("where the workflow's record puts an order in the nine steps", () => {
  it.each([
    ["po-received", 1],
    ["fields-confirmed", 1],
    ["stock-checked", 2],
    ["spr-approval", 2],
    ["pi-sent", 3],
    ["payment-confirmed", 4],
    ["packed", 5],
    ["invoiced", 6],
  ])("reads %s as step %i", (key, position) => {
    expect(
      positionInRecord([
        at("po-received", "done"),
        at(key, "current"),
        at("shipping-documents", "upcoming"),
      ]),
    ).toBe(position);
  });

  it.each([
    ["WAREHOUSE", 7],
    ["SUPPORT", 8],
    ["LOGISTICS", 9],
  ] as const)(
    "tells the shipping papers apart by the team that has them: %s is at step %i",
    (ownerRole, position) => {
      expect(
        positionInRecord([
          at("invoiced", "done"),
          at("shipping-documents", "current", ownerRole),
        ]),
      ).toBe(position);
    },
  );

  it("says every step is done when none is left, one that was skipped among them", () => {
    expect(
      positionInRecord([
        at("po-received", "done"),
        at("spr-approval", "skipped", "APPROVER"),
        at("shipping-documents", "done", "LOGISTICS"),
      ]),
    ).toBe(ALL_DONE);
  });

  it("says so too when only the money on credit terms is still to come", () => {
    const record = (last: OrderStep["state"]) => [
      at("po-received", "done"),
      at("payment-confirmed", "upcoming", "FINANCE"),
      at("shipping-documents", last, "LOGISTICS"),
    ];
    expect(positionInRecord(record("done"))).toBe(ALL_DONE);
    expect(positionInRecord(record("current"))).toBe(9);
  });

  it("says nothing rather than guess", () => {
    // A record with nothing in it.
    expect(positionInRecord([])).toBeNull();
    // An order that stopped where it was, as a cancelled one does.
    expect(
      positionInRecord([
        at("po-received", "done"),
        at("stock-checked", "upcoming"),
      ]),
    ).toBeNull();
    // A step this page does not know, and a team that never has the papers.
    expect(positionInRecord([at("customs", "current")])).toBeNull();
    expect(
      positionInRecord([at("shipping-documents", "current", "FINANCE")]),
    ).toBeNull();
  });
});

describe("since when an order waits at its step", () => {
  const INVOICED = "2026-11-06T04:00:00.000Z";
  const HANDED_ON = "2026-11-08T04:00:00.000Z";
  /** An order with its papers at one of the three teams that have them in turn. */
  const papersAt = (
    ownerRole: OrderStep["ownerRole"],
    kind: OrderTimelineEvent["kind"] = "task.created",
  ) => ({
    steps: [
      { ...step("invoiced", "done"), completedAt: INVOICED },
      step("shipping-documents", "current", ownerRole),
    ],
    timeline: [
      entry(
        1,
        HANDED_ON,
        kind,
        { kind: "system", name: "OrderPilot" },
        "Task for a team: Shipping documents",
      ),
    ],
    payment: { prepaymentPercent: "30", amountDue: null, confirmations: [] },
  });

  it.each([
    ["Support, who tells the customer", "SUPPORT", 8],
    ["Logistics, who follows the papers", "LOGISTICS", 9],
  ] as const)(
    "is since the task of %s, because no step was finished before it",
    (_, ownerRole, position) => {
      expect(waitingInRecord(papersAt(ownerRole), position)).toEqual(
        new Date(HANDED_ON),
      );
    },
  );

  it("is since the invoice for the warehouse, also when a hold gave it a newer task", () => {
    expect(waitingInRecord(papersAt("WAREHOUSE"), 7)).toEqual(
      new Date(INVOICED),
    );
  });

  it("is since the invoice too where the record has no task", () => {
    expect(waitingInRecord(papersAt("SUPPORT", "reminder.sent"), 8)).toEqual(
      new Date(INVOICED),
    );
  });

  it("is not known for an order whose step this page does not know", () => {
    expect(waitingInRecord(papersAt("FINANCE"), null)).toBeUndefined();
  });
});

describe("the steps that the record still has to come", () => {
  it("are those ahead, and the payment on credit terms after the goods were packed", () => {
    expect(
      openInRecord([
        at("pi-sent", "done"),
        at("spr-approval", "skipped", "APPROVER"),
        at("payment-confirmed", "upcoming", "FINANCE"),
        at("packed", "done", "WAREHOUSE"),
        at("invoiced", "current"),
        at("shipping-documents", "upcoming", "LOGISTICS"),
        at("customs", "upcoming"),
      ]),
    ).toEqual(new Set([4, 9]));
  });
});

describe("who finished each step of the record, and when", () => {
  const MORNING = "2026-11-05T01:00:00.000Z";
  const NOON = "2026-11-05T04:00:00.000Z";
  const LATER = "2026-11-06T04:00:00.000Z";
  const done = (key: string, completedAt: string): OrderStep => ({
    ...step(
      key,
      "done",
      key === "shipping-documents" ? "LOGISTICS" : "SUPPORT",
    ),
    completedAt,
  });
  let n = 0;
  const by = (
    name: string,
    moment: string,
    kind: OrderTimelineEvent["kind"] = "step.completed",
  ) => entry((n += 1), moment, kind, { kind: "user", name }, "What was done");

  it("is told by the act that stands at the moment of the step", () => {
    expect(
      finishedInRecord({
        steps: [
          done("po-received", MORNING),
          done("fields-confirmed", MORNING),
          done("pi-sent", NOON),
          done("payment-confirmed", LATER),
          step("packed", "current", "WAREHOUSE"),
        ],
        timeline: [
          by("Mei Tan", MORNING, "order.received"),
          by("Mei Tan", MORNING),
          by("Priya Nair", NOON),
          by("Grace Ong", LATER, "payment.confirmed"),
        ],
      }),
    ).toEqual(
      new Map([
        [1, { actor: "Mei Tan", at: new Date(MORNING) }],
        [3, { actor: "Priya Nair", at: new Date(NOON) }],
        [4, { actor: "Grace Ong", at: new Date(LATER) }],
      ]),
    );
  });

  it("is the later one of two that are one step in the journey, whichever stands first", () => {
    const timeline = [by("Priya Nair", NOON), by("Rachel Goh", LATER)];
    const check = done("stock-checked", NOON);
    const approval = done("spr-approval", LATER);
    for (const steps of [
      [check, approval],
      [approval, check],
    ]) {
      expect(finishedInRecord({ steps, timeline }).get(2)).toEqual({
        actor: "Rachel Goh",
        at: new Date(LATER),
      });
    }
  });

  it("puts the shipping papers last, where Logistics follows them", () => {
    expect([
      ...finishedInRecord({
        steps: [done("shipping-documents", NOON)],
        timeline: [by("Arjun Mehta", NOON)],
      }).keys(),
    ]).toEqual([9]);
  });

  it("is not said by the task or the reminder of the same moment, nor of a step that is open", () => {
    expect(
      finishedInRecord({
        steps: [
          done("packed", NOON),
          { ...step("invoiced", "current"), completedAt: LATER },
        ],
        timeline: [
          by("OrderPilot", NOON, "task.created"),
          by("OrderPilot", NOON, "reminder.sent"),
          by("Mei Tan", LATER),
        ],
      }).size,
    ).toBe(0);
  });
});
