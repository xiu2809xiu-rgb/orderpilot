import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { profileOf } from "./field-profile.js";
import {
  TYPED_FIELD_TYPES,
  typedExpectationOf,
  type TypedFieldType,
} from "./typed-fields-catalogue.js";
import { renderTypedFieldsSection } from "./typed-fields-report.js";
import {
  buildTypedFixture,
  casesOfType,
  resultsOfType,
  type TypedFixture,
} from "./typed-fields-fixture.js";

// The three sections of the report, in the words a person reads. The words that
// say the figure is a regression check of the Mock AI's rules, and not a measure
// of a model, are pinned here so that nobody can take them out.

let fixture: TypedFixture;
beforeAll(async () => {
  fixture = await buildTypedFixture();
}, 300_000);
afterAll(() => {
  fixture.dispose();
});

const sectionOf = (type: TypedFieldType, bad?: boolean) => {
  const caseId = casesOfType(fixture, type).find(
    (c) => c.set === "holdout",
  )?.id;
  return renderTypedFieldsSection(
    resultsOfType(
      fixture,
      type,
      bad === true && caseId !== undefined
        ? {
            caseId,
            by: (g) =>
              g.map((f) =>
                f.id === "lines.quantity[0]"
                  ? { ...f, value: "9999", confidence: 0.5 }
                  : f,
              ),
          }
        : undefined,
    ),
    typedExpectationOf(casesOfType(fixture, type), type),
    profileOf(type),
  );
};

const HEADINGS: Readonly<Record<TypedFieldType, string>> = {
  PROFORMA_INVOICE:
    "## Fields of a PI: the Mock AI's rules on synthetic documents (a regression check, not a measure of a model)",
  SALES_INVOICE:
    "## Fields of an invoice: the Mock AI's rules on synthetic documents (a regression check, not a measure of a model)",
  PACKING_LIST:
    "## Fields of a packing list: the Mock AI's rules on synthetic documents (a regression check, not a measure of a model)",
};

describe.each(TYPED_FIELD_TYPES)("the section of $type", ({ type }) => {
  it("is headed for what it is", () => {
    expect(sectionOf(type).text.split("\n")[0]).toBe(HEADINGS[type]);
  });

  it("gives its field and document counts in its first line, and says where the demo ones come from", () => {
    const lines = sectionOf(type).text.split("\n");
    const total = casesOfType(fixture, type).length;
    // A regex written out, never built from a string (Semgrep refuses a built one).
    const first =
      /^\d+ of \d+ fields right \(100\.0%\) in (\d+) documents: \d of the 6 demo documents of customer orders that are not POs, which the PO section leaves out and this section scores, 5 hold-out and 1 Chromium-printed\.$/.exec(
        lines[2] ?? "",
      );
    expect(first?.[1]).toBe(String(total));
  });

  it("says the figure is a regression check and not a measure of a model, in words that stay", () => {
    const { text } = sectionOf(type);
    expect(text).toContain("This figure is not independent.");
    expect(text).toContain(
      "were written on these templates, and all the generated documents share one layout, so they differ by data only.",
    );
    expect(text).toContain(
      "The figure shows that the harness and the rules work and that nothing has regressed. It says nothing about how a model reads real papers,",
    );
    expect(text).toContain(
      "A real model's figure is a person's alone, through `pnpm eval:app --fields-by-type`.",
    );
    expect(text).toContain("Promptfoo's own pass flag is not the verdict.");
    expect(text).toContain(
      "its line about documents that are not POs means they are not scored for the PO's gate.",
    );
  });

  it("has its own gate line, with the type's own match-critical keys", () => {
    const words =
      type === "PACKING_LIST"
        ? "part number and quantity"
        : "part number, quantity, unit price and currency";
    const name = {
      PROFORMA_INVOICE: "PI",
      SALES_INVOICE: "Invoice",
      PACKING_LIST: "Packing list",
    }[type];
    const section = sectionOf(type);
    expect(section.pass).toBe(true);
    expect(section.text).toContain(
      `${name} gate: PASS (target 95.0% of fields, no confident wrong or invented value, every ${words} right, a hold-out of 5, no error).`,
    );
    expect(section.text).not.toContain("\nGate:");
  });

  it("fails in the words of the gate, with the gate line saying FAIL", () => {
    const bad = sectionOf(type, true);
    expect(bad.pass).toBe(false);
    expect(bad.text).toMatch(/gate: FAIL/);
    expect(bad.text).toMatch(/- .* are \d+ right of \d+\. All must be right\./);
    expect(bad.text).toContain("lines.quantity[0] (wrong)");
  });

  it("has a table with the counts of documents beside the fields", () => {
    const { text } = sectionOf(type);
    expect(text).toContain(
      "| Group | Documents | Fields right | Match-critical right | Confident faults | Documents all right |",
    );
    expect(text).toMatch(/\| Hold-out \| 5 \| \d+ of \d+ \(100\.0%\) \|/);
    expect(text).toMatch(
      /\| Chromium-printed \(not made by our generator\) \| 1 \|/,
    );
  });
});

describe("what each section says it does not read", () => {
  it("names the four bank keys of a PI and says a value given for one is invented", () => {
    const { text } = sectionOf("PROFORMA_INVOICE");
    expect(text).toContain(
      "Not read, and never scored as missed: bankBeneficiary, bankName, bankAccountNo, swiftCode. A bank detail is never a field, so a value given for one of them is an invented value and fails the gate at 0.9 confidence or more.",
    );
    expect(text).toMatch(/\d+ entries of the truth were set aside/);
  });

  it("names the carton and weight keys of a packing list and says a value given for one fails nothing", () => {
    const { text } = sectionOf("PACKING_LIST");
    expect(text).toContain(
      "Not read yet, and never scored as missed: lines.cartons, lines.grossWeight, totalCartons, totalGrossWeight. A value given for one of them is listed below as read but not scored, and fails nothing.",
    );
  });

  it("says an invoice has none", () => {
    expect(sectionOf("SALES_INVOICE").text).toContain(
      "Not read: none. Every field the truth holds is scored.",
    );
  });

  it("lists a carton count a reader gave under read but not scored", () => {
    const type = "PACKING_LIST";
    const caseId = casesOfType(fixture, type)[0]?.id ?? "";
    const results = resultsOfType(fixture, type, {
      caseId,
      by: (g) => [...g, { id: "totalCartons", value: "4", confidence: 0.95 }],
    });
    const { text, pass } = renderTypedFieldsSection(
      results,
      typedExpectationOf(casesOfType(fixture, type), type),
      profileOf(type),
    );
    expect(pass).toBe(true);
    expect(text).toContain(
      `### Read but not scored\n- ${caseId}: totalCartons`,
    );
  });
});
