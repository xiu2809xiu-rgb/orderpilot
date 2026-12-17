import {
  AccuracyGate,
  TARGET,
  figuresOf,
  type CaseResult,
  type Expectation,
  type Figures,
  type ScoredCase,
} from "./accuracy-report.js";

// The report a person reads, as Markdown. Plain words, and every table carries
// the number of documents beside the percentage, because five documents say
// less than the percentage looks like it says (ADR 0093).

const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

const row = (name: string, f: Figures): string =>
  `| ${name} | ${String(f.documents)} | ${String(f.fields.correct)} of ${String(f.fields.total)} (${pct(f.fields.rate)}) | ${pct(f.perDocumentMean)} | ${String(f.required.correct)} of ${String(f.required.total)} | ${String(f.critical.correct)} of ${String(f.critical.total)} | ${String(f.wrongAtNinety + f.inventedAtNinety)} | ${String(f.documentsCorrect)} |`;

const HEAD = [
  "| Group | Documents | Fields right | Mean per document | Required fields right | Match-critical right | Confident faults | Documents all right |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
];

export interface ReportInput {
  readonly mode: string;
  readonly results: readonly CaseResult[];
  readonly expected: Expectation;
  /** The real model is what is measured, so the title may say accuracy. */
  readonly appMode?: boolean;
  /** Says what read the POs and what the figure means. The Mock AI harness's own when left out. */
  readonly disclaimer?: string;
  /** A plain line placed under the disclaimer. */
  readonly note?: string;
}

const HARNESS_DISCLAIMER =
  "Synthetic demo data. This run reads POs with the Mock AI rules, which were written and tuned on these templates. Its score shows that the harness works and guards against regressions. It is not a measure of accuracy on real documents. The 95% target is measured only when a person runs a real model through the app (`pnpm eval:app`).";

export function renderReport(input: ReportInput): {
  readonly text: string;
  readonly pass: boolean;
} {
  const verdict = new AccuracyGate().check(input.results, input.expected);
  const scored = input.results.flatMap((r): ScoredCase[] =>
    r.score === null
      ? []
      : [{ caseId: r.caseId, set: r.set, layout: r.layout, score: r.score }],
  );
  const part = (pick: (c: ScoredCase) => boolean): Figures =>
    figuresOf(scored.filter(pick));
  const layouts = [...new Set(scored.map((c) => c.layout))].sort();
  const kinds = Object.entries(figuresOf(scored).byKind);

  const misses = scored.flatMap((c) => {
    const bad = c.score.fields.filter((f) => f.verdict !== "correct");
    return bad.length === 0
      ? []
      : [
          `- ${c.caseId}: ${bad.map((f) => `${f.id} (${f.verdict}${f.wrongAtNinety ? ", confident" : ""})`).join(", ")}`,
        ];
  });
  const invented = scored.flatMap((c) =>
    c.score.invented.length === 0
      ? []
      : [
          `- ${c.caseId}: ${c.score.invented.map((i) => `${i.id}${i.confident ? " (confident)" : ""}`).join(", ")}`,
        ],
  );

  const text = [
    `# ${input.appMode === true ? "Extraction accuracy" : "Extraction harness"}: ${input.mode}`,
    "",
    input.disclaimer ?? HARNESS_DISCLAIMER,
    ...(input.note === undefined ? [] : ["", input.note]),
    "",
    `Gate: ${verdict.pass ? "PASS" : "FAIL"} (target ${pct(TARGET)} of fields, no confident wrong or invented value, every part number, quantity, unit price and currency right).`,
    ...verdict.failures.map((f) => `- ${f}`),
    "",
    "Scored: every field the ground truth holds. Not scored: fields the ground truth does not hold, the scanned PO (it needs the vision step), and the 6 documents that are not POs. Lines are compared by position. Empty values count as missed. Money and quantity are compared as exact decimals, with no tolerance.",
    "",
    ...HEAD,
    row("All documents", figuresOf(scored)),
    row(
      "Demo POs",
      part((c) => c.set === "demo"),
    ),
    row(
      "Hold-out POs",
      part((c) => c.set === "holdout"),
    ),
    row(
      "Chromium-printed PO (not made by our generator)",
      part((c) => c.set === "chromium"),
    ),
    ...layouts.map((l) =>
      row(
        `Layout ${l}`,
        part((c) => c.layout === l),
      ),
    ),
    "",
    "| Field kind | Fields right |",
    "| --- | --- |",
    ...kinds.map(
      ([kind, t]) =>
        `| ${kind} | ${String(t.correct)} of ${String(t.total)} (${pct(t.rate)}) |`,
    ),
    "",
    `Documents whose number of lines differs from the truth: ${String(figuresOf(scored).lineCountMismatches)}. Values invented for fields the truth lacks: ${String(figuresOf(scored).invented)} (reported, not part of the headline).`,
    "",
    "## Fields not right",
    ...(misses.length === 0 ? ["None."] : misses),
    "",
    "## Invented values",
    ...(invented.length === 0 ? ["None."] : invented),
    "",
  ].join("\n");
  return { text, pass: verdict.pass };
}
