import { ORDER_STATUSES, type OrderStatus } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  OrderStateMachine,
  type OrderSnapshot,
} from "./order-state-machine.js";
import { poRevisionOf } from "./po-revision.js";

const AT = new Date("2026-11-05T02:00:00.000Z");
const machine = new OrderStateMachine();

const at = (
  status: OrderStatus,
  changes: Partial<OrderSnapshot> = {},
): OrderSnapshot => ({
  status,
  prepaymentDue: "100.00",
  stockCoversOrder: true,
  holds: [],
  resumeTo: null,
  enteredAt: "2026-11-01T00:00:00.000Z",
  ...changes,
});

/** Whether the flow takes the event that a confirmed PO version brings. */
function flowTakes(order: OrderSnapshot): boolean {
  try {
    machine.apply(
      order,
      {
        type: "PO_REVISED",
        poVersionNo: 2,
        total: "80.00",
        prepaymentDue: null,
      },
      { kind: "system", name: "order handoff" },
      AT,
    );
    return true;
  } catch {
    return false;
  }
}

describe("whether an order takes another PO version", () => {
  it.each(["Confirmed", "StockChecked", "AwaitingSpr", "SprApproved"] as const)(
    "is open at %s, before the PI goes out",
    (status) => {
      expect(poRevisionOf(at(status))).toBe("open");
    },
  );

  it.each([
    "AwaitingPayment",
    "Paid",
    "Packing",
    "Invoiced",
    "Released",
    "AwaitingShippingDocuments",
  ] as const)("says at %s that the PI has gone out", (status) => {
    expect(poRevisionOf(at(status))).toBe("pi-sent");
  });

  it.each(["Closed", "Cancelled"] as const)(
    "says that a %s order is finished",
    (status) => {
      expect(poRevisionOf(at(status))).toBe("finished");
    },
  );

  it("is open while short stock alone holds the order, which the revised PO answers", () => {
    expect(
      poRevisionOf(
        at("OnHold", { holds: ["stock"], resumeTo: "StockChecked" }),
      ),
    ).toBe("open");
  });

  it.each([[["check:r1"]], [["stock", "check:r1"]], [["payment"]]])(
    "waits while %j holds the order",
    (holds) => {
      expect(
        poRevisionOf(at("OnHold", { holds, resumeTo: "StockChecked" })),
      ).toBe("on-hold");
    },
  );

  it("looks at where a held order was held: after the PI, that is what stands in the way", () => {
    expect(
      poRevisionOf(at("OnHold", { holds: ["check:r1"], resumeTo: "Packing" })),
    ).toBe("pi-sent");
  });

  it("is open exactly where the flow takes a confirmed PO version", () => {
    // An order of ours starts with its fields confirmed, so none is at Received.
    const places = ORDER_STATUSES.filter((status) => status !== "Received");
    const orders = places.flatMap((status) =>
      status === "OnHold"
        ? places.flatMap((resumeTo) =>
            [["stock"], ["check:r1"], ["stock", "check:r1"]].map((holds) =>
              at("OnHold", { holds, resumeTo }),
            ),
          )
        : [at(status)],
    );
    // Short stock holds an order only at its stock check.
    const real = orders.filter(
      ({ holds, resumeTo }) =>
        !holds.includes("stock") || resumeTo === "StockChecked",
    );
    expect(real.length).toBeGreaterThan(places.length);
    for (const order of real) {
      expect(
        poRevisionOf(order) === "open",
        `${order.status} ${String(order.resumeTo)} ${order.holds.join("+")}`,
      ).toBe(flowTakes(order));
    }
  });
});
