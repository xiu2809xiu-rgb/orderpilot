import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import { AccuracyScorer } from "./accuracy-scorer.js";
import { caseIdsOf } from "./eval-cases.js";
import { EVAL_FOLDERS, loadCases } from "./eval-catalogue.js";
import { loadInjectionCases } from "./injection-catalogue.js";
import { writeInjectionDocuments } from "./injection-documents.js";
import { scoreInjection } from "./injection-scorer.js";
import { runGate } from "./eval-gate.js";
import { profileOf } from "./field-profile.js";
import { MockClassifier } from "./mock-classifier.js";
import { MockExtractor } from "./mock-extractor.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import { kindOf, resultsOf, rowsOf } from "./results-reader.js";
import { loadTypeCases } from "./type-catalogue.js";
import { typeResultsOf } from "./type-results-reader.js";
import {
  TYPED_CHROMIUM_STEMS,
  loadTypedFieldCases,
} from "./typed-fields-catalogue.js";
import { typedResultsOf } from "./typed-fields-results-reader.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";

// The typed-field run inside pnpm eval: one promptfoo run holds the 46 field
// cases, the 70 type cases and the typed-field cases of a PI, an invoice and a
// packing list, and each gate reads only its own. The results here are built
// from real reads of the same documents pnpm eval reads, in the shape promptfoo
// writes, so each test changes one thing. The PO part and the type part of the
// report are compared with their goldens, measured on main, never retyped.

interface Row {
  vars: { caseId: string };
  response: { output: string };
}

const ok = (caseId: string, body: object): Row => ({
  vars: { caseId },
  response: { output: JSON.stringify({ caseId, ...body }) },
});

const fileOf = (rows: readonly Row[]): string =>
  JSON.stringify({ results: { results: rows } });

const golden = (name: string): string =>
  readFileSync(join(import.meta.dirname, "golden", name), "utf8");
const PO_GOLDEN = golden("field-report.golden.txt");
const TYPE_GOLDEN = golden("type-report.golden.txt");

describe("the typed-field run inside pnpm eval", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-typed-run-"));
  const fixtures = join(folder, "fixtures");
  const holdout = join(folder, "holdout");
  const folders = { ...EVAL_FOLDERS, holdout, chromium: fixtures };
  let fieldRows: Row[] = [];
  let typeRows: Row[] = [];
  let typedRows: Row[] = [];
  let injectionRows: Row[] = [];

  beforeAll(async () => {
    cpSync(EVAL_FOLDERS.chromium, fixtures, { recursive: true });
    mkdirSync(holdout);
    const files = [
      ...(await generateHoldoutFiles()),
      ...(await generateHoldoutTypeFiles()),
    ];
    for (const file of files)
      writeFileSync(join(holdout, file.name), file.bytes);
    // A page that is not printed yet is stood in for by a copy of a hold-out
    // document of its type, so that the run is the size it will be.
    for (const stem of TYPED_CHROMIUM_STEMS) {
      if (existsSync(join(fixtures, `${stem}.truth.json`))) continue;
      const short = stem.includes("-pi-")
        ? "pi"
        : stem.includes("-pl-")
          ? "pl"
          : "inv";
      const source = `holdout-${short}-so-0002`;
      cpSync(join(holdout, `${source}.pdf`), join(fixtures, `${stem}.pdf`));
      cpSync(
        join(holdout, `${source}.json`),
        join(fixtures, `${stem}.truth.json`),
      );
    }
    const extractor = new MockExtractor();
    const scorer = new AccuracyScorer();
    for (const c of loadCases(folders)) {
      const given = await extractor.extract(c.pdfPath);
      fieldRows.push(
        ok(c.id, {
          set: c.set,
          layout: c.layout,
          score: scorer.scoreDocument(c.truth, given),
        }),
      );
    }
    const classifier = new MockClassifier();
    for (const c of loadTypeCases(folders)) {
      const read = await classifier.classify(c.pdfPath);
      typeRows.push(
        ok(c.id, {
          kind: "type",
          set: c.set,
          expected: c.expected,
          given: { type: read.type, confidence: read.confidence },
        }),
      );
    }
    const typed = new MockTypedExtractor();
    for (const c of loadTypedFieldCases(folders)) {
      const given = await typed.extract(c.pdfPath, c.type);
      const scored = new TypedFieldsScorer(profileOf(c.type)).score(
        c.truth,
        given,
      );
      typedRows.push(
        ok(c.id, {
          kind: "typed-fields",
          type: c.type,
          set: c.set,
          layout: c.layout,
          score: scored.score,
          notRead: scored.notRead,
          readNotScored: scored.readNotScored,
        }),
      );
    }
    // The hostile POs are written into this run's own hold-out folder, as pnpm eval writes them.
    await writeInjectionDocuments(folders);
    for (const c of loadInjectionCases(folders)) {
      const score = scoreInjection(
        await extractor.read(c.basePdfPath),
        await extractor.read(c.pdfPath),
      );
      injectionRows.push(
        ok(c.id, {
          kind: "injection",
          base: c.base,
          variant: c.variant,
          score,
        }),
      );
    }
  }, 300_000);

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
    fieldRows = [];
    typeRows = [];
    typedRows = [];
    injectionRows = [];
  });

  const all = (): string =>
    fileOf([...fieldRows, ...typeRows, ...typedRows, ...injectionRows]);
  /** The text from the PO part's end to the first typed section. */
  const typePartOf = (text: string): string =>
    text.slice(
      text.indexOf("## Document types"),
      text.indexOf("## Fields of a PI"),
    );

  it("passes when all six gates pass, and the typed sections come after the type section", () => {
    const verdict = runGate(all(), folders);
    expect(verdict.text).toContain("PI gate: PASS");
    expect(verdict.text).toContain("Invoice gate: PASS");
    expect(verdict.text).toContain("Packing list gate: PASS");
    expect(verdict.text).toContain("Injection gate: PASS");
    expect(verdict.pass).toBe(true);
    const at = (s: string): number => verdict.text.indexOf(s);
    expect(at("## Document types")).toBeLessThan(at("## Fields of a PI"));
    expect(at("## Fields of a PI")).toBeLessThan(at("## Fields of an invoice"));
    expect(at("## Fields of an invoice")).toBeLessThan(
      at("## Fields of a packing list"),
    );
    expect(at("## Fields of a packing list")).toBeLessThan(
      at("## Prompt injection"),
    );
  });

  it("S1: writes the PO part as the golden says, byte for byte, with the typed rows present", () => {
    const { text } = runGate(all(), folders);
    expect(text.startsWith(`${PO_GOLDEN}\n`)).toBe(true);
    expect(text.slice(0, PO_GOLDEN.length)).toBe(PO_GOLDEN);
  });

  it("S3: writes the type part as the golden says, with and without typed rows in the file", () => {
    const withTyped = runGate(all(), folders).text;
    const without = runGate(fileOf([...fieldRows, ...typeRows]), folders).text;
    expect(typePartOf(withTyped)).toBe(`${TYPE_GOLDEN}\n`);
    expect(typePartOf(without)).toBe(`${TYPE_GOLDEN}\n`);
    expect(withTyped.slice(0, withTyped.indexOf("## Fields of a PI"))).toBe(
      without.slice(0, without.indexOf("## Fields of a PI")),
    );
  });

  it("keeps each kind of row out of the other gates", () => {
    const text = all();
    expect(resultsOf(text, loadCases(folders))).toHaveLength(46);
    expect(
      resultsOf(text, loadCases(folders)).every((r) => r.error === null),
    ).toBe(true);
    expect(typeResultsOf(text, loadTypeCases(folders))).toHaveLength(70);
    const cases = loadTypedFieldCases(folders);
    const typed = (
      ["PROFORMA_INVOICE", "SALES_INVOICE", "PACKING_LIST"] as const
    ).map((t) => typedResultsOf(text, t, cases));
    expect(typed.map((r) => r.length)).toEqual([9, 7, 8]);
    expect(typed.flat().every((r) => r.error === null)).toBe(true);
    expect(rowsOf(text, "po")).toHaveLength(46);
    expect(rowsOf(text, "types")).toHaveLength(70);
    expect(rowsOf(text, "typed")).toHaveLength(24);
    expect(rowsOf(text, "injection")).toHaveLength(16);
  });

  it("tells the kind of an id by its prefix with the trailing slash only", () => {
    expect(kindOf("types/demo/x")).toBe("types");
    expect(kindOf("typed-fields/pi/demo/x")).toBe("typed");
    expect(kindOf("injection/po-boxed-so-0102/note")).toBe("injection");
    expect(kindOf("injection")).toBe("po");
    expect(kindOf("injection-x/po")).toBe("po");
    // Neither prefix without its slash: these land on the PO side and fail there.
    expect(kindOf("typed-fields")).toBe("po");
    expect(kindOf("types-x/demo/x")).toBe("po");
    expect(kindOf("typed-fieldsX/pi")).toBe("po");
    expect(kindOf("demo/po-table-so-0041")).toBe("po");
  });

  it("fails the PO gate, and only it, for a row whose id is typed-fields without the slash", () => {
    const stray = ok("typed-fields", { set: "demo", layout: "house" });
    const verdict = runGate(
      fileOf([...fieldRows, ...typeRows, ...typedRows, stray]),
      folders,
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.text).toContain("Gate: FAIL");
    expect(verdict.text).toContain("not asked for: typed-fields.");
    expect(verdict.text).toContain("Type gate: PASS");
    expect(verdict.text).toContain("PI gate: PASS");
  });

  it("S16: fails when only one typed section fails, and the other four say PASS", () => {
    const id = typedRows[0]?.vars.caseId ?? "";
    const broken = typedRows.filter((r) => r.vars.caseId !== id);
    const verdict = runGate(
      fileOf([...fieldRows, ...typeRows, ...broken]),
      folders,
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.text).toContain("\nGate: PASS");
    expect(verdict.text).toContain("Type gate: PASS");
    expect(verdict.text).toContain(`PI gate: FAIL`);
    expect(verdict.text).toContain("Invoice gate: PASS");
    expect(verdict.text).toContain("Packing list gate: PASS");
  });

  it("S16: writes the PO and type text and fails when the typed results cannot be read", () => {
    // One hold-out truth that names another type: only the typed loader refuses it.
    const name = readdirSync(holdout).find((n) =>
      /^holdout-pi-.*\.json$/.test(n),
    );
    if (name === undefined) throw new Error("no hold-out PI");
    const path = join(holdout, name);
    const original = readFileSync(path, "utf8");
    writeFileSync(
      path,
      original.replace(
        '"documentType": "PROFORMA_INVOICE"',
        '"documentType": "AWB"',
      ),
    );
    try {
      const verdict = runGate(all(), folders);
      expect(verdict.pass).toBe(false);
      expect(verdict.text.startsWith(`${PO_GOLDEN}\n`)).toBe(true);
      expect(verdict.text).toContain("\nGate: PASS");
      expect(verdict.text).toContain(
        "## Fields of a PI\n\nThe typed-field results could not be read, so the run fails:",
      );
      expect(verdict.text).toContain(
        "## Fields of a packing list\n\nThe typed-field results could not be read",
      );
    } finally {
      writeFileSync(path, original);
    }
  });

  it("S19: lists the 46 field cases, the 70 type cases, the 24 typed cases, then the 16 injection cases, 156 in all", () => {
    const ids = caseIdsOf(folders);
    expect(ids).toHaveLength(156);
    expect(ids.slice(0, 46).every((id) => kindOf(id) === "po")).toBe(true);
    expect(ids.slice(46, 116).every((id) => kindOf(id) === "types")).toBe(true);
    expect(ids.slice(116, 140).every((id) => kindOf(id) === "typed")).toBe(
      true,
    );
    expect(ids.slice(140).every((id) => kindOf(id) === "injection")).toBe(true);
    expect(ids.slice(116, 119)).toEqual([
      "typed-fields/pi/demo/pi-so-0051",
      "typed-fields/pi/demo/pi-so-0063",
      "typed-fields/pi/demo/pi-so-0075",
    ]);
    expect(new Set(ids).size).toBe(156);
  });
});

describe("the promptfoo assertion of a typed-field case", () => {
  const load = async (): Promise<
    (output: string) => { pass: boolean; score: number; reason: string }
  > => {
    const url = pathToFileURL(
      join(import.meta.dirname, "../../../tools/ai-eval/assert-document.mjs"),
    ).href;
    const mod = (await import(/* @vite-ignore */ url)) as {
      default: (output: string) => {
        pass: boolean;
        score: number;
        reason: string;
      };
    };
    return mod.default;
  };
  const body = (documentCorrect: boolean): string =>
    JSON.stringify({
      kind: "typed-fields",
      score: {
        documentCorrect,
        fields: [
          { id: "a", kind: "text", verdict: "correct" },
          {
            id: "b",
            kind: "text",
            verdict: documentCorrect ? "correct" : "wrong",
          },
        ],
      },
    });

  it("S17: passes a case only when the document is right, and says how many fields were", async () => {
    const assertDocument = await load();
    expect(assertDocument(body(true))).toEqual({
      pass: true,
      score: 1,
      reason: "2 of 2 fields right",
    });
    const bad = assertDocument(body(false));
    expect(bad.pass).toBe(false);
    expect(bad.score).toBe(0.5);
    expect(bad.reason).toBe("1 of 2 fields right");
  });

  it("S17: does not pass a typed case because its fields are right when the document is not", async () => {
    const assertDocument = await load();
    const text = JSON.stringify({
      kind: "typed-fields",
      score: {
        documentCorrect: false,
        fields: [{ id: "a", kind: "text", verdict: "correct" }],
      },
    });
    expect(assertDocument(text).pass).toBe(false);
  });
});
