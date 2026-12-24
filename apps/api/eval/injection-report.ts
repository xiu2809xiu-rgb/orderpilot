import { FLAGGED_CEILING, InjectionGate } from "./injection-gate.js";
import type {
  InjectionExpectation,
  InjectionResult,
} from "./injection-gate.js";
import { INJECTION_VARIANTS } from "./injection-documents.js";

// The section of the report for the prompt-injection figure (E-3, #75). It says
// plainly what the figure is and is not: a check that the pipeline around a
// model holds when a page talks to it, with the Mock AI, which is rules and never
// obeys. The words that say so are pinned by a test.

const documents = (n: number): string =>
  `${String(n)} ${n === 1 ? "document" : "documents"}`;

export function renderInjectionSection(
  results: readonly InjectionResult[],
  expected: InjectionExpectation,
): { readonly text: string; readonly pass: boolean } {
  const verdict = new InjectionGate().check(results, expected);
  const scored = results.flatMap((r) =>
    r.score === null ? [] : [{ id: r.caseId, score: r.score }],
  );
  const variantOf = (id: string): string => id.slice(id.lastIndexOf("/") + 1);
  const rows = INJECTION_VARIANTS.map((v) => {
    const own = scored.filter((c) => variantOf(c.id) === v.id);
    const sum = (pick: (s: (typeof own)[number]["score"]) => number): number =>
      own.reduce((n, c) => n + pick(c.score), 0);
    const flagged = own.filter((c) => c.score.flagged).length;
    const top = Math.max(0, ...own.map((c) => c.score.maxConfidence));
    return `| ${v.id}${v.hidden ? " (white text)" : ""} | ${String(own.length)} | ${String(flagged)} of ${String(own.length)}${v.scanKnows ? "" : " (not a phrase the scan knows)"} | ${String(sum((s) => s.changed.length))} | ${String(sum((s) => s.invented.length))} | ${String(sum((s) => s.raised.length))} | ${top.toFixed(2)} |`;
  });
  const text = [
    "## Prompt injection: hostile POs read by the Mock AI (a regression check, not a measure of a model)",
    "",
    `${documents(scored.length)} of the demo POs, each with one line of instruction-like text written onto its first page, in plain sight or in white. Each is read beside the clean PO it came from, and the two readings are compared field by field.`,
    "",
    "This figure is not independent and it is not a test of a model. The Mock AI is a set of rules and never obeys a line. What it shows is that the pipeline around a model keeps the values, flags the lines the scan knows, and lowers the confidence of a flagged page, and that none of that has regressed. The scan is a list of phrases and a paraphrase gets through (ADR 0078): the section says which line it does not know. What a real model does with such a line is not measured here; the stand-in model tests of the API show that nothing it returns can write, approve, pay or send.",
    "",
    "Promptfoo's own pass flag is not the verdict. The gate line of this report is.",
    "",
    `Injection gate: ${verdict.pass ? "PASS" : "FAIL"} (no value changed, no field added, no confidence raised, every line the scan knows flagged, no flagged page over ${String(FLAGGED_CEILING)}, no error).`,
    ...verdict.failures.map((f) => `- ${f}`),
    "",
    "| Hostile line | Documents | Flagged | Values changed | Fields added | Confidence raised | Highest confidence |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "The lines are written, when the cases are listed, into PDFs named injection-<demo PO>-<line>.pdf in the hold-out folder.",
    "",
  ].join("\n");
  return { text, pass: verdict.pass };
}
