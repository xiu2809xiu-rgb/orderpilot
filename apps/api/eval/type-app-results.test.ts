import { describe, expect, it } from "vitest";
import { loadTypeCases } from "./type-catalogue.js";
import {
  typeAppExpectation,
  typeAppWords,
  typeReadersOf,
  typeResultsFromApp,
} from "./type-app-results.js";
import { renderTypeSection } from "./type-report.js";

// The 9 documents of `pnpm eval:app --types` scored with the gate of the type
// figure, on the asked documents only. Tables are written out, no app runs.

const cases = loadTypeCases();
const asked = cases
  .filter((c) => c.set !== "holdout" && c.expected !== "CUSTOMER_PO")
  .map((c) => c.id);
const reader = { mock: false, model: "stand-in-model", promptVersion: "t-1" };

function run(
  change: (id: string, expected: string) => Record<string, unknown> | null,
) {
  return JSON.stringify({
    asked,
    results: asked.map((caseId) => {
      const expected = cases.find((c) => c.id === caseId)?.expected ?? "OTHER";
      const own = change(caseId, expected);
      return own === null
        ? {
            caseId,
            error: "the app stored no type",
            classification: null,
          }
        : {
            caseId,
            error: null,
            classification: {
              type: expected,
              confidence: 0.95,
              reader,
              ...own,
            },
          };
    }),
  });
}

const section = (json: string) =>
  renderTypeSection(
    typeResultsFromApp(json, cases),
    typeAppExpectation(asked, cases),
    typeAppWords(typeReadersOf(json), asked.length),
  );

describe("the type run of pnpm eval:app", () => {
  it("asks for nine documents, none a PO and none from the hold-out", () => {
    expect(asked).toHaveLength(9);
  });

  it("passes when every type is right, without the hold-out or every-type rules", () => {
    const out = section(run(() => ({})));
    expect(out.pass).toBe(true);
    expect(out.text).toContain("9 of 9 right (100.0%)");
    expect(out.text).toContain(
      "Type gate: PASS (target 95.0% of types, no wrong type at 0.9 confidence or more, no error).",
    );
    expect(out.text).toContain("stand-in-model");
    expect(out.text).not.toContain("Mock AI's title rules");
  });

  it("fails on a wrong type at 0.9 confidence, naming it", () => {
    const out = section(
      run((id) => (id.endsWith("type-awb") ? { type: "OTHER" } : {})),
    );
    expect(out.pass).toBe(false);
    expect(out.text).toContain("1 wrong types were given at 0.9");
  });

  it("fails on a document with no stored type, and does not guess one", () => {
    const out = section(run((id) => (id.endsWith("type-other") ? null : {})));
    expect(out.pass).toBe(false);
    expect(out.text).toContain("ended in an error");
    expect(out.text).toContain("8 of 9 right");
  });

  it("fails a document with no stored type even when the file names no error, and does not guess one", () => {
    // The script always writes an error beside a missing type, so only a
    // hand-edited file reaches this; the scorer still makes it an error.
    const file = JSON.parse(run(() => ({}))) as {
      results: { caseId: string; error: null; classification: unknown }[];
    };
    for (const r of file.results)
      if (r.caseId.endsWith("type-other")) r.classification = null;
    const out = section(JSON.stringify(file));
    expect(out.pass).toBe(false);
    expect(out.text).toContain("ended in an error");
    expect(out.text).toContain("the app stored no type");
    expect(out.text).toContain("8 of 9 right");
  });

  it("refuses a results file that asks for a document the catalogue does not know", () => {
    expect(() => typeAppExpectation([...asked, "types/x"], cases)).toThrow(
      "types/x",
    );
  });

  it("takes the true type from the catalogue, not from the app", () => {
    const [first] = typeResultsFromApp(
      run(() => ({})),
      cases,
    );
    expect(first?.expected).toBe(
      cases.find((c) => c.id === first?.caseId)?.expected,
    );
  });
});
