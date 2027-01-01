import {
  ORDER_STATUSES,
  type OrderStatus,
  type SprState,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  followsItsOrder,
  standingOfSample,
  type CoveredOrder,
} from "./sample-standing.js";

const ASKED_ON = "2026-11-08T03:00:00.000Z";
const MOVED_ON = "2026-11-10T06:30:00.000Z";

const suggested = { status: "suggested", requestedAt: ASKED_ON } as const;
const submitted = { status: "submitted", requestedAt: ASKED_ON } as const;
const approved = { status: "approved", requestedAt: ASKED_ON } as const;

const order = (
  status: OrderStatus,
  patch: Partial<CoveredOrder> = {},
): CoveredOrder => ({
  status,
  resumeTo: null,
  since: new Date(MOVED_ON),
  ...patch,
});

describe("a sample SPR whose order the state machine never ran", () => {
  it("stands where the data set has it, since it was asked for", () => {
    expect(standingOfSample(suggested)).toEqual({
      state: "suggested",
      held: { by: "PRODUCT_MANAGER", since: ASKED_ON },
    });
    expect(standingOfSample(submitted)).toEqual({
      state: "with-approvers",
      held: { by: "APPROVER", since: ASKED_ON },
    });
  });
});

describe("a sample SPR that came with its purchase order", () => {
  it("is ordered wherever its order stands, and waits for nobody", () => {
    for (const status of ORDER_STATUSES)
      expect(
        standingOfSample(approved, order(status, { sprRaised: true })),
        status,
      ).toEqual({ state: "ordered", held: null });
    expect(standingOfSample(approved)).toEqual({
      state: "ordered",
      held: null,
    });
  });

  it("is the only kind whose order need not be asked about", () => {
    expect(followsItsOrder(approved)).toBe(false);
    expect(followsItsOrder(suggested)).toBe(true);
    expect(followsItsOrder(submitted)).toBe(true);
  });
});

describe("a sample SPR whose order moved", () => {
  const WHERE: readonly (readonly [
    OrderStatus,
    SprState,
    "PRODUCT_MANAGER" | "APPROVER" | null,
  ])[] = [
    ["Received", "suggested", "PRODUCT_MANAGER"],
    ["Confirmed", "suggested", "PRODUCT_MANAGER"],
    ["StockChecked", "suggested", "PRODUCT_MANAGER"],
    ["AwaitingSpr", "with-approvers", "APPROVER"],
    ["SprApproved", "approved", "PRODUCT_MANAGER"],
    ["AwaitingPayment", "approved", null],
    ["Paid", "approved", null],
    ["Packing", "approved", null],
    ["Invoiced", "approved", null],
    ["Released", "approved", null],
    ["AwaitingShippingDocuments", "approved", null],
    ["Closed", "approved", null],
  ];

  it.each(WHERE)("%s: is %s, held by %s", (status, state, by) => {
    const standing = { state, held: by && { by, since: MOVED_ON } };
    expect(standingOfSample(submitted, order(status))).toEqual(standing);
    // On hold, it is where the order was held.
    expect(
      standingOfSample(submitted, order("OnHold", { resumeTo: status })),
    ).toEqual(standing);
    // What the data set said does not matter once the order says it.
    expect(
      standingOfSample(
        suggested,
        order(status, { sprRaised: state !== "suggested" }),
      ),
    ).toEqual(standing);
  });

  it("is ordered once its vendor PO is placed, and then nobody holds it", () => {
    for (const status of ["SprApproved", "AwaitingPayment", "Closed"] as const)
      expect(standingOfSample(submitted, order(status), true), status).toEqual({
        state: "ordered",
        held: null,
      });
  });

  it("is not ordered for a placed PO while it is not approved any more", () => {
    // An undo of the approval closes the task to place the PO as well.
    expect(standingOfSample(submitted, order("AwaitingSpr"), true).state).toBe(
      "with-approvers",
    );
    expect(
      standingOfSample(
        submitted,
        order("StockChecked", { sprRaised: true }),
        true,
      ).state,
    ).toBe("rejected");
  });

  it("is still only suggested when the order went on and nobody had raised it", () => {
    for (const status of ["SprApproved", "AwaitingPayment", "Closed"] as const)
      expect(standingOfSample(suggested, order(status)).state, status).toBe(
        "suggested",
      );
    expect(standingOfSample(suggested, order("Packing"))).toEqual({
      state: "suggested",
      held: null,
    });
  });

  it("covers every status there is, but the two that say nothing", () => {
    expect([...WHERE.map(([status]) => status), "OnHold", "Cancelled"]).toEqual(
      expect.arrayContaining([...ORDER_STATUSES]),
    );
  });

  it("is rejected when the order is back at the stock check with its SPR raised", () => {
    const back = order("StockChecked", { sprRaised: true });
    const rejected = {
      state: "rejected",
      held: { by: "PRODUCT_MANAGER", since: MOVED_ON },
    };
    expect(standingOfSample(suggested, back)).toEqual(rejected);
    expect(standingOfSample(submitted, back)).toEqual(rejected);
  });

  it("is not rejected at any later step, though its SPR was raised for all of them", () => {
    const later = { sprRaised: true };
    expect(standingOfSample(submitted, order("AwaitingSpr", later)).state).toBe(
      "with-approvers",
    );
    expect(standingOfSample(submitted, order("SprApproved", later)).state).toBe(
      "approved",
    );
  });

  it("is where the data set has it with a cancelled order, and waits for nobody", () => {
    expect(standingOfSample(suggested, order("Cancelled"))).toEqual({
      state: "suggested",
      held: null,
    });
    expect(standingOfSample(submitted, order("Cancelled"))).toEqual({
      state: "with-approvers",
      held: null,
    });
  });

  it("is where the data set has it when a held order does not say where it was held", () => {
    expect(standingOfSample(submitted, order("OnHold"))).toEqual({
      state: "with-approvers",
      held: { by: "APPROVER", since: MOVED_ON },
    });
  });

  it("is never held for longer than it has been there", () => {
    const longAgo = order("AwaitingSpr", {
      since: new Date("2026-10-20T03:00:00.000Z"),
    });
    expect(standingOfSample(submitted, longAgo).held?.since).toBe(ASKED_ON);
  });
});
