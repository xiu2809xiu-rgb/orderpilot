import { describe, expect, it } from "vitest";
import {
  invoiceAnswer,
  piAnswer,
  said,
  withDue,
} from "../../../../../test/support/priced-answers.js";
import { InvoiceExtractionAssembler } from "./invoice-extraction.js";
import type { InvoiceModelAnswer } from "./invoice-wire-schema.js";
import { PiExtractionAssembler } from "./pi-extraction.js";
import type { PiModelAnswer } from "./pi-wire-schema.js";
import { hostilePo, segment } from "../../../../../test/support/segments.js";

// The checks a PO, a proforma invoice and an invoice share (A-2, ADR 0096): a
// line's quantity times price, the lines against the total, a line's numbers
// on their own rows, the same text behind two lines, and a customer named
// Spectra. The PO's own tests (po-extraction.test.ts) pass untouched.

const pi = new PiExtractionAssembler();
const invoice = new InvoiceExtractionAssembler();

type Kind = "pi" | "invoice";
const cases: readonly [Kind, () => PiModelAnswer | InvoiceModelAnswer][] = [
  ["pi", () => piAnswer()],
  ["invoice", () => invoiceAnswer()],
];

/** `answer` is an object so that a test can spread either type's answer and change a part. */
function read(kind: Kind, answer: object, pages = withDue()) {
  const outcome =
    kind === "pi"
      ? pi.assemble(answer as PiModelAnswer, pages)
      : invoice.assemble(answer as InvoiceModelAnswer, pages);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome;
}

describe.each(cases)("the priced checks on a %s", (kind, make) => {
  it("confirms lines that multiply and a total that adds up", () => {
    const out = read(kind, make());
    const total = out.fields.find((f) => f.id === "total");
    expect(total?.reasons).toContain("total_adds_up");
    expect(total?.confidence).toBe(0.95);
    expect(
      out.fields.find((f) => f.id === "lines.amount[0]")?.reasons,
    ).toContain("line_adds_up");
    expect(out.warnings).toEqual([]);
  });

  it("caps a line that does not multiply at 0.6", () => {
    const answer = make();
    const [first, ...rest] = answer.lines;
    if (first === undefined) throw new Error("no line");
    // "6.00" is printed on the line's own row, so only the arithmetic is wrong: 10 times 6.00 is not 50.00.
    const pages = hostilePo(
      segment(25, 9, "30.00"),
      segment(26, 10, "45.00"),
      segment(27, 6, "6.00", [0.9, 0.29, 0.05, 0.02]),
    );
    const out = read(
      kind,
      {
        ...answer,
        lines: [{ ...first, unitPrice: said("6.00", "s27") }, ...rest],
      },
      pages,
    );
    const price = out.fields.find((f) => f.id === "lines.unitPrice[0]");
    expect(price?.reasons).toContain("line_does_not_multiply");
    expect(price?.confidence).toBeLessThanOrEqual(0.6);
  });

  it("caps a customer named Spectra at 0.5", () => {
    const answer = make();
    const pages = hostilePo(
      segment(25, 9, "30.00"),
      segment(26, 10, "45.00"),
      segment(27, 0, "Spectra Innovations", [0.06, 0.02, 0.2, 0.02]),
    );
    const out = read(
      kind,
      {
        ...answer,
        header: {
          ...answer.header,
          customerName: said("Spectra Innovations", "s27"),
        },
      },
      pages,
    );
    const customer = out.fields.find((f) => f.id === "customerName");
    expect(customer?.reasons).toContain("customer_is_supplier");
    expect(customer?.confidence).toBe(0.5);
  });

  it("makes a missing total a field at 0 with required_missing (S9)", () => {
    const answer = make();
    const out = read(kind, {
      ...answer,
      totals: { ...answer.totals, total: null },
    });
    expect(out.fields.find((f) => f.id === "total")).toMatchObject({
      value: null,
      confidence: 0,
      reasons: ["required_missing"],
    });
  });
});

describe("a proforma invoice that names Spectra as the customer (#633)", () => {
  const answer = {
    ...piAnswer(),
    header: {
      ...piAnswer().header,
      customerName: said("Spectra Innovations", "s27"),
    },
  };
  const pages = hostilePo(
    segment(25, 9, "30.00"),
    segment(26, 10, "45.00"),
    segment(27, 0, "Spectra Innovations", [0.06, 0.02, 0.2, 0.02]),
  );
  const customerOn = (issuer?: "OWN" | "VENDOR") => {
    const out = pi.assemble(answer, pages, issuer);
    if (!out.ok) throw new Error(out.reason);
    return out.fields.find((f) => f.id === "customerName");
  };

  it("is right about it on a vendor's paper", () => {
    const customer = customerOn("VENDOR");
    expect(customer?.reasons).not.toContain("customer_is_supplier");
    expect(customer?.confidence).toBe(0.95);
  });

  it("is noted on our own, and on one that nobody said is a vendor's", () => {
    for (const issuer of ["OWN", undefined] as const) {
      const customer = customerOn(issuer);
      expect(customer?.reasons).toContain("customer_is_supplier");
      expect(customer?.confidence).toBe(0.5);
    }
  });
});

describe("an invoice's required keys (S9)", () => {
  it.each(["invoiceNumber", "poNumber", "customerName", "currency"] as const)(
    "makes an invoice with no %s a field at 0 with required_missing",
    (key) => {
      const base = invoiceAnswer();
      const out = read("invoice", {
        ...base,
        header: { ...base.header, [key]: null },
      });
      expect(out.fields.find((f) => f.id === key)).toMatchObject({
        value: null,
        confidence: 0,
        reasons: ["required_missing"],
      });
    },
  );

  it("takes the value from the page, never from the model: a total quoted 99.00 where 75.00 is printed stores no value (S3)", () => {
    const base = invoiceAnswer();
    const out = read("invoice", {
      ...base,
      totals: { ...base.totals, total: said("99.00", "s24") },
    });
    const total = out.fields.find((f) => f.id === "total");
    expect(total?.value).toBeNull();
    expect(total?.confidence).toBeLessThanOrEqual(0.4);
    expect(total?.reasons).toContain("not_found_on_page");
  });
});
