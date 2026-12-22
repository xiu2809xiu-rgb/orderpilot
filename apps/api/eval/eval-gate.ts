import { expectationOf, loadCases, EVAL_FOLDERS } from "./eval-catalogue.js";
import { renderReport } from "./report-text.js";
import { resultsOf } from "./results-reader.js";
import { loadTypeCases, typeExpectationOf } from "./type-catalogue.js";
import { renderTypeSection } from "./type-report.js";
import { typeResultsOf } from "./type-results-reader.js";

// The verdict of pnpm eval: the field gate and the type gate, both of them. The
// report is the field report as it always was, then the type section under it.

/**
 * Reads promptfoo's results once and gives the report and the verdict. A
 * run passes only when both gates do. The field text is built first and never
 * depends on the type part, so a type file that cannot be read cannot hide a
 * field failure, and it fails the run in words.
 */
export function runGate(
  json: string,
  folders: typeof EVAL_FOLDERS = EVAL_FOLDERS,
): { readonly text: string; readonly pass: boolean } {
  const fields = renderReport({
    mode: "Mock AI on the demo, hold-out and Chromium POs",
    results: resultsOf(json, loadCases(folders)),
    expected: expectationOf(loadCases(folders)),
  });
  try {
    const cases = loadTypeCases(folders);
    const types = renderTypeSection(
      typeResultsOf(json, cases),
      typeExpectationOf(cases),
    );
    return {
      text: `${fields.text}\n${types.text}`,
      pass: fields.pass && types.pass,
    };
  } catch (error) {
    const why = error instanceof Error ? error.message : "unknown error";
    return {
      text: `${fields.text}\n## Document types\n\nThe type results could not be read, so the run fails: ${why}\n`,
      pass: false,
    };
  }
}
