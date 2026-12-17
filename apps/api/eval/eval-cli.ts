import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { AccuracyScorer } from "./accuracy-scorer.js";
import { expectationOf, HOLDOUT_LAYOUTS, loadCases } from "./eval-catalogue.js";
import { MockExtractor } from "./mock-extractor.js";
import { renderReport } from "./report-text.js";
import { parseApp, resultsFromApp } from "./app-results.js";
import { resultsOf } from "./results-reader.js";

// The three commands the harness's scripts call, run with tsx from apps/api:
//
//   cases <file>             writes the list of cases promptfoo runs
//   score <caseId>           reads one document with the Mock AI, prints its score as JSON
//   serve                    the same for each case id on a line of stdin, until it closes
//   cases-json                prints each case id with its PDF path, for pnpm eval:app
//   score-app <file> <folder> scores the fields pnpm eval:app took from a running app
//   gate <results> <folder>  reads promptfoo's results, applies the gate, writes the report
//
// Nothing here reads a key or opens a connection.

async function scoreCase(caseId: string): Promise<object> {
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

function writeCases(file: string): void {
  const cases = loadCases();
  mkdirSync(resolve(file, ".."), { recursive: true });
  writeFileSync(
    file,
    `${JSON.stringify(
      cases.map((c) => ({ description: c.id, vars: { caseId: c.id } })),
      null,
      2,
    )}\n`,
  );
  process.stdout.write(`${String(cases.length)} cases in ${file}\n`);
}

function gate(resultsFile: string, folder: string): void {
  const results = resultsOf(readFileSync(resultsFile, "utf8"));
  const report = renderReport({
    mode: "Mock AI on the demo, hold-out and Chromium POs",
    results,
    expected: expectationOf(loadCases()),
  });
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, "report.md"), report.text);
  process.stdout.write(`${report.text}\n`);
  process.exitCode = report.pass ? 0 : 1;
}

function scoreApp(file: string, folder: string): void {
  const json = readFileSync(file, "utf8");
  const results = resultsFromApp(json);
  const { asked, holdoutAsked } = parseApp(json);
  const small = holdoutAsked < 10 * HOLDOUT_LAYOUTS.length;
  const report = renderReport({
    mode: "the app's own AI, through a running OrderPilot (pnpm eval:app)",
    results,
    appMode: true,
    note: `Measured on ${String(asked.length)} documents. ${small ? `The hold-out is ${holdoutAsked === 0 ? "not included" : `only ${String(holdoutAsked)} documents, under 10 per layout`}, so this figure covers only these documents and is not the full hold-out figure.` : "The hold-out is included."}`,
    expected: { caseIds: asked, holdoutPerLayout: 0, layouts: [] },
  });
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, "app-report.md"), report.text);
  process.stdout.write(`${report.text}\n`);
  process.exitCode = report.pass ? 0 : 1;
}

const [command, first, second] = process.argv.slice(2);
if (command === "score" && first !== undefined)
  process.stdout.write(`${JSON.stringify(await scoreCase(first))}\n`);
else if (command === "serve") await serve();
else if (command === "cases-json")
  process.stdout.write(
    `${JSON.stringify(loadCases().map((c) => ({ id: c.id, set: c.set, layout: c.layout, pdfPath: c.pdfPath })))}\n`,
  );
else if (command === "score-app" && first !== undefined && second !== undefined)
  scoreApp(first, second);
else if (command === "cases" && first !== undefined) writeCases(first);
else if (command === "gate" && first !== undefined && second !== undefined)
  gate(first, second);
else {
  process.stderr.write(
    "Usage: eval-cli cases <file> | cases-json | score <caseId> | serve | score-app <file> <folder> | gate <results> <folder>\n",
  );
  process.exitCode = 2;
}
