import type { TypeExpectation } from "./type-catalogue.js";
import { TYPE_TARGET, TypeGate, type TypeResult } from "./type-gate.js";
import { TypeScorer, type ScoredTypeCase } from "./type-scorer.js";

// The section of the report that gives the document-type figure (ADR 0097). It
// is appended to the field report, never mixed into it, and it says plainly
// what the figure is: the Mock AI's title rules read the templates they were
// written on, so the figure is a regression check and not a measure of a model.

const pct = (rate: number | null): string =>
  rate === null ? "none" : `${(rate * 100).toFixed(1)}%`;

const documents = (n: number): string =>
  `${String(n)} ${n === 1 ? "document" : "documents"}`;

/** Words that differ when the section is not the Mock AI's run inside pnpm eval. */
export interface TypeSectionWords {
  readonly heading: string;
  readonly disclaimer: string;
  /** Paragraphs between the disclaimer and the gate line. */
  readonly scope: readonly string[];
}

export const MOCK_TYPE_WORDS: TypeSectionWords = {
  heading:
    "## Document types: the Mock AI's title rules on synthetic documents (a regression check, not a measure of a model)",
  disclaimer:
    "This figure is not independent. The Mock AI's title rules were written on these templates, and the 15 hold-out documents that are not POs share one layout, so they differ by data only. The figure shows that the harness and the rules work and that nothing has regressed. It says nothing about a real model or about real documents. A real model's figure is a person's alone, through `pnpm eval:app --types`.",
  scope: [
    "Promptfoo's own pass flag is not the verdict. The gate lines of this report are, and the field part above this section does not count these cases.",
    "The field part above says that the documents that are not POs are not scored for fields. Their type is scored here.",
  ],
};

/**
 * The rules the gate line names. The app run of `pnpm eval:app --types` turns
 * the every-type rule off, so its line must not claim it.
 */
function gateRules(expected: TypeExpectation): string[] {
  return [
    `target ${pct(TYPE_TARGET)} of types`,
    "no wrong type at 0.9 confidence or more",
    ...(expected.requiredTypes.length > 0 ? ["every type present"] : []),
    "no error",
  ];
}

export function renderTypeSection(
  results: readonly TypeResult[],
  expected: TypeExpectation,
  words: TypeSectionWords = MOCK_TYPE_WORDS,
): { readonly text: string; readonly pass: boolean } {
  const verdict = new TypeGate().check(results, expected);
  const read = results.flatMap((r): ScoredTypeCase[] => {
    const truth = expected.typeById[r.caseId];
    return r.given === null || truth === undefined
      ? []
      : [
          {
            id: r.caseId,
            set: r.set,
            expected: truth,
            given: r.given.type,
            confidence: r.given.confidence,
          },
        ];
  });
  const f = new TypeScorer().score(read);
  const asked = expected.caseIds.length;

  const text = [
    words.heading,
    "",
    `${String(f.right)} of ${String(asked)} right (${pct(asked === 0 ? null : f.right / asked)}).`,
    "",
    words.disclaimer,
    "",
    ...words.scope.flatMap((line) => [line, ""]),
    `Type gate: ${verdict.pass ? "PASS" : "FAIL"} (${gateRules(expected).join(", ")}).`,
    ...verdict.failures.map((x) => `- ${x}`),
    "",
    "| Type | Documents | Right | Recall | Given this type | Precision |",
    "| --- | --- | --- | --- | --- | --- |",
    ...f.byType.map(
      (t) =>
        `| ${t.type} | ${documents(t.expected)} | ${String(t.right)} | ${pct(t.recall)} | ${String(t.predicted)} | ${pct(t.precision)} |`,
    ),
    "",
    "| Set | Documents | Right |",
    "| --- | --- | --- |",
    ...f.bySet.map(
      (s) => `| ${s.set} | ${documents(s.total)} | ${String(s.right)} |`,
    ),
    "",
    `Right types given under 0.9 confidence (reported, not gated): ${String(f.rightBelowNinety.length)}.`,
    "",
    "### Types mixed up",
    ...(f.confusion.length === 0
      ? ["None."]
      : f.confusion.map(
          (c) => `- ${c.expected} read as ${c.given}: ${documents(c.count)}`,
        )),
    "",
    "### Right types given under 0.9 confidence",
    ...(f.rightBelowNinety.length === 0
      ? ["None."]
      : f.rightBelowNinety.map((id) => `- ${id}`)),
    "",
    "### Wrong types given at 0.9 confidence or more",
    ...(f.wrongAtNinety.length === 0
      ? ["None."]
      : f.wrongAtNinety.map((id) => {
          const c = read.find((x) => x.id === id);
          return `- ${id}${c === undefined ? "" : `: ${c.expected} read as ${c.given} at ${String(c.confidence)}`}`;
        })),
    "",
  ].join("\n");
  return { text, pass: verdict.pass };
}
