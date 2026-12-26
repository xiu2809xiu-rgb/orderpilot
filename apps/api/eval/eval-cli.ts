import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { figuresOf, type ScoredCase } from "./accuracy-report.js";
import { AccuracyScorer } from "./accuracy-scorer.js";
import {
  appDisclaimer,
  appRunOf,
  appRunSchema,
  compareRuns,
  readerLabel,
  runFileName,
  type AppRun,
} from "./app-run.js";
import { HOLDOUT_LAYOUTS, loadCases } from "./eval-catalogue.js";
import { MockExtractor } from "./mock-extractor.js";
import { renderReport } from "./report-text.js";
import { parseApp, readersOf, resultsFromApp } from "./app-results.js";
import { caseIdsOf } from "./eval-cases.js";
import { runGate } from "./eval-gate.js";
import { MockClassifier } from "./mock-classifier.js";
import { DOCUMENT_TYPES_READ_NOW } from "@orderpilot/shared";
import { loadTypeCases, TYPE_ID_PREFIX } from "./type-catalogue.js";
import {
  parseTypeApp,
  typeAppExpectation,
  typeAppWords,
  typeReadersOf,
  typeResultsFromApp,
} from "./type-app-results.js";
import { renderTypeSection } from "./type-report.js";
import { profileOf } from "./field-profile.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import {
  TYPED_ID_PREFIX,
  loadTypedFieldCases,
} from "./typed-fields-catalogue.js";
import {
  loadInjectionCases,
  INJECTION_ID_PREFIX,
} from "./injection-catalogue.js";
import { writeInjectionDocuments } from "./injection-documents.js";
import { scoreInjection } from "./injection-scorer.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";
import { renderTypedAppSection } from "./typed-fields-app-results.js";

// The commands the harness's scripts call, run with tsx from apps/api:
//
//   cases <file>             writes the list of cases promptfoo runs: the 46 field cases,
//                            then the 70 type cases whose ids start types/, then the typed-field
//                            cases of a PI, an invoice and a packing list (typed-fields/), then the
//                            16 prompt-injection cases (injection/), whose PDFs it writes first
//   score <caseId>           reads one document with the Mock AI, prints its score as JSON
//                            (a field case), its type and confidence (a types/ case) or its
//                            typed score (a typed-fields/ case)
//   serve                    the same for each case id on a line of stdin, until it closes
//   cases-json                prints each case id with its PDF path, for pnpm eval:app
//   type-cases-json          prints the 70 type cases with their true type and whether the app
//                            reads the fields of that type, for pnpm eval:app --types
//   typed-cases-json         prints the 24 typed-field cases with their set, their type and
//                            whether the app reads that type, for pnpm eval:app --fields-by-type
//   score-app-typed-fields <file> <folder> scores the fields pnpm eval:app --fields-by-type
//                            took from a running app and writes <folder>/app-fields-by-type-report.md
//   score-app-types <file> <folder> scores the types pnpm eval:app --types took from a
//                            running app and writes <folder>/app-types-report.md
//   score-app <file> <folder> scores the fields pnpm eval:app took from a running app,
//                            and keeps the run in <folder>/app-runs
//   compare [folder]         puts the kept runs side by side (pnpm eval:compare)
//   gate <results> <folder>  reads promptfoo's results, applies the field gate, the type
//                            gate, the three typed-field gates and the prompt-injection gate, writes the report; it passes only if all do
//
// Nothing here reads a key or opens a connection.

const OUT = resolve(import.meta.dirname, "../../../eval-out");

const classifier = new MockClassifier();

async function scoreType(caseId: string): Promise<object> {
  const found = loadTypeCases().find((c) => c.id === caseId);
  if (found === undefined) throw new Error(`No such case: ${caseId}`);
  const read = await classifier.classify(found.pdfPath);
  return {
    caseId,
    kind: "type",
    set: found.set,
    expected: found.expected,
    given: { type: read.type, confidence: read.confidence },
  };
}

async function scoreTypedFields(caseId: string): Promise<object> {
  const found = loadTypedFieldCases().find((c) => c.id === caseId);
  if (found === undefined) throw new Error(`No such case: ${caseId}`);
  const given = await new MockTypedExtractor().extract(
    found.pdfPath,
    found.type,
  );
  const scored = new TypedFieldsScorer(profileOf(found.type)).score(
    found.truth,
    given,
  );
  return {
    caseId,
    kind: "typed-fields",
    type: found.type,
    set: found.set,
    layout: found.layout,
    score: scored.score,
    notRead: scored.notRead,
    readNotScored: scored.readNotScored,
  };
}

async function scoreInjectionCase(caseId: string): Promise<object> {
  const found = loadInjectionCases().find((c) => c.id === caseId);
  if (found === undefined) throw new Error(`No such case: ${caseId}`);
  const reader = new MockExtractor();
  const score = scoreInjection(
    await reader.read(found.basePdfPath),
    await reader.read(found.pdfPath),
  );
  return {
    caseId,
    kind: "injection",
    base: found.base,
    variant: found.variant,
    score,
  };
}

async function scoreCase(caseId: string): Promise<object> {
  if (caseId.startsWith(INJECTION_ID_PREFIX)) return scoreInjectionCase(caseId);
  if (caseId.startsWith(TYPE_ID_PREFIX)) return scoreType(caseId);
  if (caseId.startsWith(TYPED_ID_PREFIX)) return scoreTypedFields(caseId);
  const found = loadCases().find((c) => c.id === caseId);
  if (found === undefined) throw new Error(`No such case: ${caseId}`);
  const given = await new MockExtractor().extract(found.pdfPath);
  const score = new AccuracyScorer().scoreDocument(found.truth, given);
  return { caseId, set: found.set, layout: found.layout, score };
}

/**
 * Stays up and answers one case id per line with one line of JSON. One
 * process for the whole run, because starting TypeScript for each document
 * costs more than reading it.
 */
async function serve(): Promise<void> {
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    const caseId = line.trim();
    if (caseId === "") continue;
    let reply: object;
    try {
      reply = { ok: true, ...(await scoreCase(caseId)) };
    } catch (error) {
      reply = {
        ok: false,
        caseId,
        error: error instanceof Error ? error.message : "unknown error",
      };
    }
    process.stdout.write(`${JSON.stringify(reply)}\n`);
  }
}

async function writeCases(file: string): Promise<void> {
  // The hostile PDFs are made here, before promptfoo starts reading them.
  await writeInjectionDocuments();
  const ids = caseIdsOf();
  mkdirSync(resolve(file, ".."), { recursive: true });
  writeFileSync(
    file,
    `${JSON.stringify(
      ids.map((id) => ({ description: id, vars: { caseId: id } })),
      null,
      2,
    )}\n`,
  );
  process.stdout.write(`${String(ids.length)} cases in ${file}\n`);
}

function gate(resultsFile: string, folder: string): void {
  const report = runGate(readFileSync(resultsFile, "utf8"));
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, "report.md"), report.text);
  process.stdout.write(`${report.text}\n`);
  process.exitCode = report.pass ? 0 : 1;
}

function scoreAppTypes(file: string, folder: string): void {
  const json = readFileSync(file, "utf8");
  const { asked } = parseTypeApp(json);
  const section = renderTypeSection(
    typeResultsFromApp(json),
    typeAppExpectation(asked),
    typeAppWords(typeReadersOf(json), asked.length),
  );
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, "app-types-report.md"), section.text);
  process.stdout.write(`${section.text}\n`);
  process.exitCode = section.pass ? 0 : 1;
}

function scoreAppTypedFields(file: string, folder: string): void {
  const section = renderTypedAppSection(readFileSync(file, "utf8"));
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, "app-fields-by-type-report.md"), section.text);
  process.stdout.write(`${section.text}\n`);
  process.exitCode = section.pass ? 0 : 1;
}

function scoreApp(file: string, folder: string): void {
  const json = readFileSync(file, "utf8");
  const results = resultsFromApp(json);
  const { asked, holdoutAsked } = parseApp(json);
  const readers = readersOf(json);
  const small = holdoutAsked < 10 * HOLDOUT_LAYOUTS.length;
  const report = renderReport({
    mode: `${readerLabel(readers)}, through a running OrderPilot (pnpm eval:app)`,
    results,
    appMode: true,
    disclaimer: appDisclaimer(readers),
    note: `Measured on ${String(asked.length)} documents. ${small ? `The hold-out is ${holdoutAsked === 0 ? "not included" : `only ${String(holdoutAsked)} documents, under 10 per layout`}, so this figure covers only these documents and is not the full hold-out figure.` : "The hold-out is included."}`,
    expected: { caseIds: asked, holdoutPerLayout: 0, layouts: [] },
  });
  const scored = results.flatMap((r): ScoredCase[] =>
    r.score === null
      ? []
      : [{ caseId: r.caseId, set: r.set, layout: r.layout, score: r.score }],
  );
  const run = appRunOf({
    at: new Date(),
    readers,
    asked,
    holdoutAsked,
    errors: results.length - scored.length,
    pass: report.pass,
    figures: figuresOf(scored),
  });
  const runs = resolve(folder, "app-runs");
  mkdirSync(runs, { recursive: true });
  writeFileSync(resolve(folder, "app-report.md"), report.text);
  writeFileSync(
    resolve(runs, runFileName(run)),
    `${JSON.stringify(run, null, 2)}\n`,
  );
  process.stdout.write(
    `${report.text}\nThis run is kept in ${runs}. pnpm eval:compare puts every kept run side by side.\n`,
  );
  process.exitCode = report.pass ? 0 : 1;
}

/** Reads every kept run of pnpm eval:app and writes them side by side. A .json file that is not a run is named and left out. */
function compare(folder: string): void {
  const runsFolder = resolve(folder, "app-runs");
  let names: string[] = [];
  try {
    names = readdirSync(runsFolder)
      .filter((n) => n.endsWith(".json"))
      .sort();
  } catch (error) {
    // No folder yet is no runs yet, and compareRuns says so. Anything else is a real fault.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const runs: AppRun[] = [];
  const skipped: string[] = [];
  for (const name of names) {
    try {
      runs.push(
        appRunSchema.parse(
          JSON.parse(readFileSync(resolve(runsFolder, name), "utf8")),
        ),
      );
    } catch {
      skipped.push(name);
    }
  }
  const text = `${compareRuns(runs)}${skipped.length === 0 ? "" : `\nNot a run file, so left out: ${skipped.join(", ")}.\n`}`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, "compare.md"), text);
  process.stdout.write(text);
}

const [command, first, second] = process.argv.slice(2);
if (command === "score" && first !== undefined)
  process.stdout.write(`${JSON.stringify(await scoreCase(first))}\n`);
else if (command === "serve") await serve();
else if (command === "cases-json")
  process.stdout.write(
    `${JSON.stringify(loadCases().map((c) => ({ id: c.id, set: c.set, layout: c.layout, pdfPath: c.pdfPath })))}\n`,
  );
else if (command === "type-cases-json")
  process.stdout.write(
    `${JSON.stringify(
      loadTypeCases().map((c) => ({
        id: c.id,
        set: c.set,
        layout: c.layout,
        pdfPath: c.pdfPath,
        expected: c.expected,
        // The cost line reads this, so it moves with the list of types the app reads.
        readable: (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(
          c.expected,
        ),
      })),
    )}\n`,
  );
else if (command === "typed-cases-json")
  process.stdout.write(
    `${JSON.stringify(
      loadTypedFieldCases().map((c) => ({
        id: c.id,
        set: c.set,
        type: c.type,
        pdfPath: c.pdfPath,
        // The cost line reads this, so it moves with the list of types the app reads.
        readable: (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(
          c.type,
        ),
      })),
    )}\n`,
  );
else if (
  command === "score-app-typed-fields" &&
  first !== undefined &&
  second !== undefined
)
  scoreAppTypedFields(first, second);
else if (
  command === "score-app-types" &&
  first !== undefined &&
  second !== undefined
)
  scoreAppTypes(first, second);
else if (command === "score-app" && first !== undefined && second !== undefined)
  scoreApp(first, second);
else if (command === "cases" && first !== undefined) await writeCases(first);
// pnpm runs this from apps/api, so a folder given on the command line is taken from where pnpm was started.
else if (command === "compare")
  compare(
    first === undefined
      ? OUT
      : resolve(process.env.INIT_CWD ?? process.cwd(), first),
  );
else if (command === "gate" && first !== undefined && second !== undefined)
  gate(first, second);
else {
  process.stderr.write(
    "Usage: eval-cli cases <file> | cases-json | score <caseId> | serve | score-app <file> <folder> | type-cases-json | typed-cases-json | score-app-typed-fields <file> <folder> | score-app-types <file> <folder> | compare [folder] | gate <results> <folder>\n",
  );
  process.exitCode = 2;
}
