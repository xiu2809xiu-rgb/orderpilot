import { expectationOf, loadCases, EVAL_FOLDERS } from "./eval-catalogue.js";
import { profileOf } from "./field-profile.js";
import { loadInjectionCases } from "./injection-catalogue.js";
import { renderInjectionSection } from "./injection-report.js";
import { injectionResultsOf } from "./injection-results-reader.js";
import { renderReport } from "./report-text.js";
import { resultsOf } from "./results-reader.js";
import { loadTypeCases, typeExpectationOf } from "./type-catalogue.js";
import { renderTypeSection } from "./type-report.js";
import { typeResultsOf } from "./type-results-reader.js";
import {
  TYPED_FIELD_TYPES,
  loadTypedFieldCases,
  typedExpectationOf,
} from "./typed-fields-catalogue.js";
import {
  TYPED_WORDS,
  renderTypedFieldsSection,
} from "./typed-fields-report.js";
import { typedResultsOf } from "./typed-fields-results-reader.js";

// The verdict of pnpm eval: the field gate, the type gate, the three gates of
// the typed-field figures and the prompt-injection gate, all six. The report is the field report as it
// always was, then the type section, then one section for each typed figure, then the prompt-injection section.

interface Section {
  readonly text: string;
  readonly pass: boolean;
}

/**
 * Reads promptfoo's results once and gives the report and the verdict. A
 * run passes only when all six gates do: the field gate, the type gate, the
 * three typed-field gates and the prompt-injection gate. The field text is built first and
 * never depends on the type part, and the type part never depends on the typed
 * ones, so a file that cannot be read cannot hide an earlier failure: it fails
 * the run in words, and each added part has a catch of its own.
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
  const parts = [fields.text];
  let pass = fields.pass;
  const add = (heading: string, what: string, build: () => Section): void => {
    try {
      const section = build();
      parts.push(section.text);
      pass = pass && section.pass;
    } catch (error) {
      const why = error instanceof Error ? error.message : "unknown error";
      parts.push(
        `${heading}\n\nThe ${what} results could not be read, so the run fails: ${why}\n`,
      );
      pass = false;
    }
  };
  add("## Document types", "type", () => {
    const cases = loadTypeCases(folders);
    return renderTypeSection(
      typeResultsOf(json, cases),
      typeExpectationOf(cases),
    );
  });
  for (const { type } of TYPED_FIELD_TYPES) {
    add(`## Fields of ${TYPED_WORDS[type].name}`, "typed-field", () => {
      const cases = loadTypedFieldCases(folders);
      return renderTypedFieldsSection(
        typedResultsOf(json, type, cases),
        typedExpectationOf(cases, type),
        profileOf(type),
      );
    });
  }
  add("## Prompt injection", "prompt-injection", () => {
    const cases = loadInjectionCases(folders);
    return renderInjectionSection(injectionResultsOf(json), {
      caseIds: cases.map((c) => c.id),
      scanKnowsById: Object.fromEntries(cases.map((c) => [c.id, c.scanKnows])),
    });
  });
  return { text: parts.join("\n"), pass };
}
