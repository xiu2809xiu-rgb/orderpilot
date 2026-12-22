import { describe, expect, it } from "vitest";
import {
  HAND_EXPECTATION,
  FIRST_PI_ID,
  allRight,
  withWrong,
} from "./type-gate-fixtures.js";
import { renderTypeSection } from "./type-report.js";

describe("the type section of the report", () => {
  const good = renderTypeSection(allRight(), HAND_EXPECTATION);

  it("is headed for what it is, and says how many are right", () => {
    expect(good.text).toContain(
      "## Document types: the Mock AI's title rules on synthetic documents (a regression check, not a measure of a model)",
    );
    expect(good.text).toContain("70 of 70 right (100.0%).");
  });

  it("says that the figure is not independent and is not a real model's", () => {
    expect(good.text).toContain("This figure is not independent.");
    expect(good.text).toContain(
      "A real model's figure is a person's alone, through `pnpm eval:app --types`.",
    );
  });

  it("says that promptfoo's pass flag is not the verdict", () => {
    expect(good.text).toContain(
      "Promptfoo's own pass flag is not the verdict.",
    );
  });

  it("has a gate line, a table with 1 document beside a type that has one, and its own lists", () => {
    expect(good.pass).toBe(true);
    expect(good.text).toContain(
      "Type gate: PASS (target 95.0% of types, no wrong type at 0.9 confidence or more, every type present, no error).",
    );
    expect(good.text).toContain(
      "| AWB | 1 document | 1 | 100.0% | 1 | 100.0% |",
    );
    expect(good.text).toContain("| CUSTOMER_PO | 46 documents | 46 |");
    expect(good.text).toContain("### Types mixed up\nNone.");
  });

  it("fails with the words of the gate and lists the wrong type with its confidence", () => {
    const bad = renderTypeSection(
      withWrong(FIRST_PI_ID, "CUSTOMER_PO", 0.95),
      HAND_EXPECTATION,
    );
    expect(bad.pass).toBe(false);
    expect(bad.text).toContain("Type gate: FAIL");
    expect(bad.text).toContain(
      "wrong types were given at 0.9 confidence or more",
    );
    expect(bad.text).toContain(
      `- ${FIRST_PI_ID}: PROFORMA_INVOICE read as CUSTOMER_PO at 0.95`,
    );
    expect(bad.text).toContain(
      "- PROFORMA_INVOICE read as CUSTOMER_PO: 1 document",
    );
    expect(bad.text).toContain("69 of 70 right");
  });

  it("counts a right type under 0.9 apart, and does not fail the gate for it", () => {
    const run = allRight().map((r) =>
      r.caseId === FIRST_PI_ID
        ? { ...r, given: { type: r.expected, confidence: 0.4 } }
        : r,
    );
    const section = renderTypeSection(run, HAND_EXPECTATION);
    expect(section.pass).toBe(true);
    expect(section.text).toContain(
      "Right types given under 0.9 confidence (reported, not gated): 1.",
    );
    expect(section.text).toContain(`- ${FIRST_PI_ID}`);
  });
});
