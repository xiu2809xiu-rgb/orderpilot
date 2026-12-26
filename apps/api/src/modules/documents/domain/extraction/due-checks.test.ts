import { describe, expect, it } from "vitest";
import {
  piAnswer,
  said,
  withDue,
} from "../../../../../test/support/priced-answers.js";
import { PiExtractionAssembler } from "./pi-extraction.js";
import type { PiModelAnswer } from "./pi-wire-schema.js";

// A proforma invoice's due split against its total (S8, A-2, ADR 0096), and its
// required keys (S9). The page is the fixture of segments.ts with the amount
// due now (30.00) and the balance (45.00) added to it.

const assembler = new PiExtractionAssembler();

function fieldsOf(answer: PiModelAnswer) {
  const outcome = assembler.assemble(answer, withDue());
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome;
}

const byId = (out: ReturnType<typeof fieldsOf>, id: string) =>
  out.fields.find((f) => f.id === id);

describe("a proforma invoice's due split (S8)", () => {
  it("leaves a split that adds up to the total at 0.95, with no due reason", () => {
    const out = fieldsOf(piAnswer());
    for (const id of ["amountDue", "balanceDue"]) {
      expect(byId(out, id)?.confidence).toBe(0.95);
      expect(byId(out, id)?.reasons).not.toContain("due_does_not_add_up");
      expect(byId(out, id)?.reasons).not.toContain("due_not_checked");
    }
  });

  it("caps both at 0.6 when the two do not add up to the total", () => {
    const out = fieldsOf(piAnswer({ balanceDue: said("30.00", "s25") }));
    for (const id of ["amountDue", "balanceDue"]) {
      expect(byId(out, id)?.confidence).toBe(0.6);
      expect(byId(out, id)?.reasons).toContain("due_does_not_add_up");
      expect(byId(out, id)?.uncertain).toBe(true);
    }
    expect(byId(out, "total")?.reasons).not.toContain("due_does_not_add_up");
  });

  it("caps a lone due amount at 0.85, because it cannot be checked", () => {
    const out = fieldsOf(piAnswer({ balanceDue: null }));
    expect(byId(out, "amountDue")?.confidence).toBe(0.85);
    expect(byId(out, "amountDue")?.reasons).toContain("due_not_checked");
    expect(byId(out, "balanceDue")).toBeUndefined();
  });

  it("caps both at 0.85 when the total is not read", () => {
    const out = fieldsOf(piAnswer({ total: null }));
    for (const id of ["amountDue", "balanceDue"]) {
      expect(byId(out, id)?.confidence).toBe(0.85);
      expect(byId(out, id)?.reasons).toContain("due_not_checked");
    }
  });

  it("adds no field and no cap when no due amount is printed", () => {
    const out = fieldsOf(piAnswer({ amountDue: null, balanceDue: null }));
    expect(byId(out, "amountDue")).toBeUndefined();
    expect(byId(out, "balanceDue")).toBeUndefined();
    expect(byId(out, "total")?.confidence).toBe(0.95);
  });

  it("reads a full prepayment: the amount due is the total and the balance is 0.00", () => {
    const out = fieldsOf(
      piAnswer({
        amountDue: said("75.00", "s24"),
        balanceDue: said("0.00", "s25"),
      }),
    );
    expect(byId(out, "amountDue")?.reasons).not.toContain(
      "due_does_not_add_up",
    );
  });
});

describe("a proforma invoice's required keys (S9)", () => {
  it.each([
    ["piNumber", { piNumber: null }],
    ["poNumber", { poNumber: null }],
    ["customerName", { customerName: null }],
    ["currency", { currency: null }],
  ] as const)(
    "makes a PI with no %s a field at 0 with required_missing",
    (key, header) => {
      const base = piAnswer();
      const out = fieldsOf({
        ...base,
        header: { ...base.header, ...header },
      });
      expect(byId(out, key)).toMatchObject({
        value: null,
        confidence: 0,
        reasons: ["required_missing"],
      });
    },
  );

  it("makes a PI with no total, no unit price or no quantity a field at 0", () => {
    const base = piAnswer();
    const [first, ...rest] = base.lines;
    if (first === undefined) throw new Error("no line");
    const out = fieldsOf({
      ...base,
      lines: [{ ...first, unitPrice: null, quantity: null }, ...rest],
      totals: { ...base.totals, total: null },
    });
    for (const id of ["lines.unitPrice[0]", "lines.quantity[0]", "total"]) {
      expect(byId(out, id)).toMatchObject({
        value: null,
        confidence: 0,
        reasons: ["required_missing"],
      });
    }
  });
});
