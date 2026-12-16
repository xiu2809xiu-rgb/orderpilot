import {
  ROLES,
  orderFlowSchema,
  type UnmaskedOrderFlow,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { maskAmount } from "../../governance/domain/masking.js";
import { maskFlow } from "./flow-view.js";

const PAID = {
  id: "7c1b3f0e-3b7a-4d62-9a3e-0d2f6a1b9c11",
  orderNo: "SO-0051",
  paymentType: "prepayment",
  amount: "2580.11",
  currencyCode: "USD",
  reference: "SYN-REF-001",
  paidOn: "2026-11-02",
  confirmedAt: "2026-11-02T03:00:00.000Z",
  confirmedBy: "Finance demo",
} as const;

function flowWith(
  payment: UnmaskedOrderFlow["payment"],
): Readonly<UnmaskedOrderFlow> {
  return {
    order: {
      no: "SO-0051",
      sellToCustomerNo: "C-0001",
      customerName: "Synthetic Customer",
      externalDocumentNo: "PO-1",
      orderDate: "2026-11-01",
    },
    steps: [],
    timeline: [],
    payment,
    documents: [],
  };
}

const PAID_FLOW = flowWith({
  prepaymentPercent: "100",
  amountDue: "1200.50",
  confirmations: [PAID],
});

describe("maskFlow (#275)", () => {
  it("gives every role the amounts as the selling price's rule shows them", () => {
    for (const role of ROLES) {
      const view = maskFlow(PAID_FLOW, role);
      expect(view.payment.confirmations[0]?.amount, role).toEqual(
        maskAmount(role, "2580.11"),
      );
      expect(view.payment.amountDue, role).toEqual(maskAmount(role, "1200.50"));
      expect(view.payment.confirmations[0]?.reference, role).toEqual(
        maskAmount(role, PAID.reference),
      );
    }
  });

  it("hides the figure for Warehouse and Logistics and shows it to Finance", () => {
    for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
      const view = maskFlow(PAID_FLOW, role);
      expect(view.payment.confirmations[0]?.amount).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
      expect(JSON.stringify(view)).not.toContain("2580.11");
      expect(JSON.stringify(view)).not.toContain("1200.50");
    }
    const finance = maskFlow(PAID_FLOW, "FINANCE");
    expect(finance.payment.confirmations[0]?.amount).toMatchObject({
      masked: false,
      value: "2580.11",
    });
  });

  it("hides the bank reference from the roles that cannot see amounts, since a figure can be typed into it", () => {
    const typed = flowWith({
      prepaymentPercent: "100",
      amountDue: null,
      confirmations: [{ ...PAID, reference: "TT USD 5800.78" }],
    });
    for (const role of ["WAREHOUSE", "LOGISTICS", "SYSTEM_ADMIN"] as const) {
      const view = maskFlow(typed, role);
      expect(view.payment.confirmations[0]?.reference, role).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
      expect(JSON.stringify(view), role).not.toContain("5800.78");
    }
    expect(
      maskFlow(typed, "FINANCE").payment.confirmations[0]?.reference,
    ).toMatchObject({ masked: false, value: "TT USD 5800.78" });
  });

  it("fails closed for a missing or unknown role", () => {
    const unknown: unknown = "RETIRED_ROLE";
    for (const viewer of [undefined, null, unknown as never]) {
      const view = maskFlow(PAID_FLOW, viewer);
      expect(view.payment.confirmations[0]?.amount).toMatchObject({
        masked: true,
        value: null,
      });
      expect(view.payment.amountDue).toMatchObject({
        masked: true,
        value: null,
      });
      expect(view.payment.confirmations[0]?.reference).toMatchObject({
        masked: true,
        value: null,
      });
      expect(JSON.stringify(view)).not.toContain(PAID.reference);
      expect(JSON.stringify(view)).not.toContain("2580.11");
    }
  });

  it("returns a new object and never changes its input", () => {
    const input = structuredClone(PAID_FLOW) as UnmaskedOrderFlow;
    // Frozen all the way down: a write to the input would throw.
    const frozen: UnmaskedOrderFlow = Object.freeze({
      ...input,
      payment: Object.freeze({
        ...input.payment,
        confirmations: Object.freeze(
          input.payment.confirmations.map((paid) => Object.freeze({ ...paid })),
        ) as UnmaskedOrderFlow["payment"]["confirmations"],
      }),
    });
    const view = maskFlow(frozen, "WAREHOUSE");
    expect(view).not.toBe(frozen);
    expect(view.payment).not.toBe(frozen.payment);
    expect(frozen.payment.amountDue).toBe("1200.50");
    expect(frozen.payment.confirmations[0]?.amount).toBe("2580.11");
    expect(frozen.payment.confirmations[0]?.reference).toBe(PAID.reference);
    expect(frozen).toEqual(PAID_FLOW);
  });

  it("keeps nothing due as nothing due, and every other field as it was", () => {
    const none = flowWith({
      prepaymentPercent: "0",
      amountDue: null,
      confirmations: [],
    });
    const view = maskFlow(none, "WAREHOUSE");
    expect(view.payment.amountDue).toBeNull();
    expect(view.payment.confirmations).toEqual([]);
    expect(view.order).toEqual(none.order);
    expect(view.payment.prepaymentPercent).toBe("0");
    const kept = maskFlow(PAID_FLOW, "WAREHOUSE").payment.confirmations[0];
    expect(kept).toMatchObject({
      id: PAID.id,
      paymentType: "prepayment",
      currencyCode: "USD",
      paidOn: PAID.paidOn,
    });
  });

  it("produces what the route's schema accepts", () => {
    for (const role of ROLES) {
      expect(
        orderFlowSchema.safeParse(maskFlow(PAID_FLOW, role)).success,
        role,
      ).toBe(true);
    }
  });
});
