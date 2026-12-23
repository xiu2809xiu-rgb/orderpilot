import { beforeAll, describe, expect, it } from "vitest";
import type { GivenField } from "./accuracy-scorer.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import {
  loadTypedFieldCases,
  type TypedFieldCase,
} from "./typed-fields-catalogue.js";
import {
  parseTypedApp,
  renderTypedAppSection,
  typedAppExpectation,
  typedAppWords,
  typedReadersOf,
  typedResultsFromApp,
} from "./typed-fields-app-results.js";

// What `pnpm eval:app --fields-by-type` hands over, scored. The run is built from
// what the Mock AI really reads from the six demo documents, with one value
// changed for a fault, and every test asserts the sentence of its own fault.

let cases: TypedFieldCase[] = [];
const given = new Map<string, readonly GivenField[]>();
const reader = {
  mock: true,
  model: "mock-po-rules",
  promptVersion: "fields-1",
};

beforeAll(async () => {
  cases = loadTypedFieldCases().filter((c) => c.set === "demo");
  const extractor = new MockTypedExtractor();
  for (const c of cases)
    given.set(c.id, await extractor.extract(c.pdfPath, c.type));
}, 120_000);

interface Row {
  caseId: string;
  error: string | null;
  decided: "confirm" | "change" | null;
  storedType: string | null;
  reader: typeof reader | null;
  fields: readonly GivenField[];
}

function run(edit?: (row: Row) => Row, only?: readonly string[]): string {
  const rows = cases.map((c): Row => ({
    caseId: c.id,
    error: null,
    decided: "confirm",
    storedType: c.type,
    reader,
    fields: given.get(c.id) ?? [],
  }));
  const out = rows.map((r) => (edit === undefined ? r : edit(r)));
  return JSON.stringify({
    asked: only ?? cases.map((c) => c.id),
    results: out,
  });
}

const idOf = (type: string, nth = 0): string =>
  cases.filter((c) => c.type === type).map((c) => c.id)[nth] ?? "";

const failLines = (text: string): string[] =>
  text
    .split("\n")
    .filter((l) => l.startsWith("- ") && !l.startsWith("- typed-fields/"));

describe("the six demo documents as a running app stored them", () => {
  it("passes the three gates with what the Mock AI reads, with no Chromium page and no hold-out", () => {
    expect(cases).toHaveLength(6);
    const section = renderTypedAppSection(run(), cases);
    expect(section.pass).toBe(true);
    expect(section.text).toContain("PI gate: PASS");
    expect(section.text).toContain("Invoice gate: PASS");
    expect(section.text).toContain("Packing list gate: PASS");
    expect(section.text).not.toContain("Chromium-printed");
    expect(section.text).toContain(
      "running app stored them (pnpm eval:app --fields-by-type)",
    );
  });

  it("scores with the type of the catalogue, not what the file says, and takes the truth from the catalogue", () => {
    const results = typedResultsFromApp(run(), cases);
    expect(results).toHaveLength(6);
    expect(results.map((r) => r.type)).toEqual(cases.map((c) => c.type));
    expect(results.every((r) => r.set === "demo" && r.error === null)).toBe(
      true,
    );
  });

  it("fails a wrong match-critical quantity at 0.5 confidence with its own sentence and no other", () => {
    const target = idOf("PROFORMA_INVOICE");
    const text = renderTypedAppSection(
      run((r) =>
        r.caseId === target
          ? {
              ...r,
              fields: r.fields.map((f) =>
                f.id === "lines.quantity[0]"
                  ? { ...f, value: "999999", confidence: 0.5 }
                  : f,
              ),
            }
          : r,
      ),
      cases,
    );
    expect(text.pass).toBe(false);
    expect(text.text).toContain("PI gate: FAIL");
    expect(failLines(text.text).filter((l) => l.includes("right of"))).toEqual([
      expect.stringMatching(
        /^- Part number, quantity, unit price and currency are \d+ right of \d+\. All must be right\.$/,
      ),
    ]);
    expect(text.text).toContain("Invoice gate: PASS");
    expect(text.text).toContain("Packing list gate: PASS");
  });

  it("fails a wrong description at 0.9 confidence with its own sentence", () => {
    const target = idOf("SALES_INVOICE");
    const fields = (given.get(target) ?? []).map((f) =>
      f.id === "lines.description[0]"
        ? { ...f, value: "Something else", confidence: 0.95 }
        : f,
    );
    const text = renderTypedAppSection(
      run((r) => (r.caseId === target ? { ...r, fields } : r)),
      cases,
    );
    expect(text.pass).toBe(false);
    expect(failLines(text.text)).toContain(
      "- 1 wrong values were given at 0.9 confidence or more. None may be.",
    );
  });

  it("fails an invented bank detail at 0.9 confidence, because a bank detail is never a field", () => {
    const target = idOf("PROFORMA_INVOICE");
    const text = renderTypedAppSection(
      run((r) =>
        r.caseId === target
          ? {
              ...r,
              fields: [
                ...r.fields,
                { id: "bankAccountNo", value: "000", confidence: 0.95 },
              ],
            }
          : r,
      ),
      cases,
    );
    expect(text.pass).toBe(false);
    expect(failLines(text.text)).toContain(
      "- 1 values were invented for fields the truth lacks, at 0.9 confidence or more. None may be.",
    );
  });

  it("lists a carton value as read but not scored, and fails nothing for it", () => {
    const target = idOf("PACKING_LIST");
    const text = renderTypedAppSection(
      run((r) =>
        r.caseId === target
          ? {
              ...r,
              fields: [
                ...r.fields,
                { id: "totalCartons", value: "9", confidence: 0.95 },
              ],
            }
          : r,
      ),
      cases,
    );
    expect(text.pass).toBe(true);
    expect(text.text).toContain(`- ${target}: totalCartons`);
  });

  it("fails a document that ended in an error, with the app's reason, and never counts it as dropped", () => {
    const target = idOf("PACKING_LIST", 1);
    const text = renderTypedAppSection(
      run((r) =>
        r.caseId === target
          ? {
              ...r,
              error: "the document ended FAILED (provider_failed)",
              fields: [],
            }
          : r,
      ),
      cases,
    );
    expect(text.pass).toBe(false);
    expect(text.text).toContain("Packing list gate: FAIL");
    expect(text.text).toContain(
      `${target} (the document ended FAILED (provider_failed))`,
    );
  });

  it("fails a result that is missing and one that is repeated, in words", () => {
    const missing = cases[0]?.id ?? "";
    const without = JSON.parse(run()) as { asked: string[]; results: Row[] };
    without.results = without.results.filter((r) => r.caseId !== missing);
    const a = renderTypedAppSection(JSON.stringify(without), cases);
    expect(a.pass).toBe(false);
    expect(a.text).toContain(`No result for: ${missing}.`);
    const twice = JSON.parse(run()) as { asked: string[]; results: Row[] };
    twice.results.push(firstRow(twice.results));
    const b = renderTypedAppSection(JSON.stringify(twice), cases);
    expect(b.pass).toBe(false);
    expect(b.text).toContain(`More than one result for: ${missing}.`);
  });

  it("fails a result for a case that nobody asked for", () => {
    const extra = JSON.parse(run()) as { asked: string[]; results: Row[] };
    extra.results.push({
      ...firstRow(extra.results),
      caseId: "typed-fields/pi/demo/none",
    });
    const text = renderTypedAppSection(JSON.stringify(extra), cases);
    expect(text.pass).toBe(false);
    expect(text.text).toContain("typed-fields/pi/demo/none");
  });

  it("refuses an asked id the catalogue does not know, rather than shrinking its own count", () => {
    expect(() =>
      typedAppExpectation(
        ["typed-fields/pi/demo/none"],
        "PROFORMA_INVOICE",
        cases,
      ),
    ).toThrow(/does not know: typed-fields\/pi\/demo\/none/);
  });

  it("fails a type with no result at all, in words", () => {
    const pis = cases
      .filter((c) => c.type !== "SALES_INVOICE")
      .map((c) => c.id);
    const only = JSON.parse(run(undefined, pis)) as {
      asked: string[];
      results: Row[];
    };
    only.results = only.results.filter((r) => pis.includes(r.caseId));
    const text = renderTypedAppSection(JSON.stringify(only), cases);
    expect(text.pass).toBe(false);
    expect(text.text).toContain("Invoice gate: FAIL");
    expect(text.text).toContain("The run returned no results.");
  });

  it("says what the person did to each type and what the AI had stored, apart from the figure", () => {
    const target = idOf("PROFORMA_INVOICE");
    const text = renderTypedAppSection(
      run((r) =>
        r.caseId === target
          ? { ...r, decided: "change", storedType: "SALES_INVOICE" }
          : r,
      ),
      cases,
    ).text;
    expect(text).toContain(
      `- ${target}: a person changed the type (the AI had stored SALES_INVOICE)`,
    );
    expect(text).toContain("a person confirmed the type PACKING_LIST");
  });

  it("names the reader, and says a Mock AI run shows only that the command works", () => {
    expect(typedReadersOf(run())).toEqual([reader]);
    expect(typedAppWords([reader], 6)).toContain(
      "Mock AI (mock-po-rules), so this run shows only that the command works",
    );
    expect(typedAppWords([], 6)).toContain("says nothing about any model");
    expect(typedAppWords([reader, { ...reader, model: "x" }], 6)).toContain(
      "not one model's",
    );
    expect(
      typedAppWords([{ ...reader, mock: false, model: "gemini" }], 6),
    ).toContain("read these documents with gemini");
    expect(typedAppWords([reader], 6)).toContain(
      "6 documents of the demo set, so the figure is small",
    );
    expect(typedAppWords([reader], 6)).toContain(
      "a first look and not the 95% target measured",
    );
  });

  it("counts one model once when each type was read with its own prompt, as the app answers", () => {
    // The app's fields reply names the prompt of the type, so one Mock AI run on
    // the review site on 23 Dec gave three prompt versions and one model.
    const promptOf: Readonly<Record<string, string>> = {
      PROFORMA_INVOICE: "extract-pi/1",
      SALES_INVOICE: "extract-invoice/1",
      PACKING_LIST: "extract-packing-list/1",
    };
    const json = run((row) => ({
      ...row,
      reader: {
        ...reader,
        promptVersion: promptOf[row.storedType ?? ""] ?? "unknown",
      },
    }));
    const readers = typedReadersOf(json);
    expect(readers).toHaveLength(1);
    expect(renderTypedAppSection(json, cases).text).toContain(
      "Mock AI (mock-po-rules), so this run shows only that the command works",
    );
  });

  it("parses a results file with no decision recorded, and refuses one that is not a run", () => {
    const json = JSON.stringify({
      asked: ["a"],
      results: [{ caseId: "a", error: "x", fields: [] }],
    });
    expect(parseTypedApp(json).results[0]?.decided).toBeNull();
    expect(() => parseTypedApp("{}")).toThrow();
  });
});

function firstRow(rows: readonly Row[]): Row {
  const [row] = rows;
  if (row === undefined) throw new Error("no rows");
  return row;
}
