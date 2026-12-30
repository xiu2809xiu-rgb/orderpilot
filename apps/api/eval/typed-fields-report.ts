import {
  TARGET,
  figuresOf,
  type EvalSet,
  type Figures,
  type ScoredCase,
} from "./accuracy-report.js";
import type { FieldProfile } from "./field-profile.js";
import type {
  TypedExpectation,
  TypedFieldType,
} from "./typed-fields-catalogue.js";
import {
  TypedFieldsGate,
  criticalWords,
  type TypedResult,
} from "./typed-fields-gate.js";

// The sections of the report that give the field figure of a PI, an invoice and
// a packing list (#632). Each is appended after the type section and says
// plainly what the figure is: the Mock AI's rules for these types were written
// on the templates it reads, so the figure is a regression check and not a
// measure of a model. The words that say so are pinned by a test.

const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

const documents = (n: number): string =>
  `${String(n)} ${n === 1 ? "document" : "documents"}`;

/** The words that differ from one type's section to another's. */
interface TypeWords {
  /** "a PI", for the heading and the sentences. */
  readonly name: string;
  /** "PI", for the gate line. */
  readonly gate: string;
}

export const TYPED_WORDS: Readonly<Record<TypedFieldType, TypeWords>> = {
  PROFORMA_INVOICE: { name: "a PI", gate: "PI" },
  SALES_INVOICE: { name: "an invoice", gate: "Invoice" },
  PACKING_LIST: { name: "a packing list", gate: "Packing list" },
};

const row = (name: string, f: Figures): string =>
  `| ${name} | ${String(f.documents)} | ${String(f.fields.correct)} of ${String(f.fields.total)} (${pct(f.fields.rate)}) | ${String(f.critical.correct)} of ${String(f.critical.total)} | ${String(f.wrongAtNinety + f.inventedAtNinety)} | ${String(f.documentsCorrect)} |`;

const HEAD = [
  "| Group | Documents | Fields right | Match-critical right | Confident faults | Documents all right |",
  "| --- | --- | --- | --- | --- | --- |",
];

/** What the section says about the keys that are set aside, by the reason the profile gives. */
function notReadLine(profile: FieldProfile, setAside: number): string {
  const never = [...profile.notRead]
    .filter(([, reason]) => reason === "never-a-field")
    .map(([key]) => key);
  const notYet = [...profile.notRead]
    .filter(([, reason]) => reason === "not-read-yet")
    .map(([key]) => key);
  if (never.length === 0 && notYet.length === 0) {
    return "Not read: none. Every field the truth holds is scored.";
  }
  const sentences: string[] = [];
  if (never.length > 0) {
    sentences.push(
      `Not read, and never scored as missed: ${never.join(", ")}. A bank detail is never a field, so a value given for one of them is an invented value and fails the gate at 0.9 confidence or more.`,
    );
  }
  if (notYet.length > 0) {
    sentences.push(
      `Not read yet, and never scored as missed: ${notYet.join(", ")}. A value given for one of them is listed below as read but not scored, and fails nothing.`,
    );
  }
  sentences.push(
    `${String(setAside)} entries of the truth were set aside for this reason.`,
  );
  return sentences.join(" ");
}

/** The three lists of a type's block, one line to a document; the app report writes the same ones. */
export function typedLists(
  scored: readonly ScoredCase[],
  results: readonly TypedResult[],
): {
  readonly misses: string[];
  readonly invented: string[];
  readonly readNotScored: string[];
} {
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
  const readNotScored = results.flatMap((r) =>
    r.readNotScored.length === 0
      ? []
      : [`- ${r.caseId}: ${r.readNotScored.join(", ")}`],
  );
  return { misses, invented, readNotScored };
}

export function renderTypedFieldsSection(
  results: readonly TypedResult[],
  expected: TypedExpectation,
  profile: FieldProfile,
): { readonly text: string; readonly pass: boolean } {
  const verdict = new TypedFieldsGate(profile).check(results, expected);
  const words = TYPED_WORDS[expected.type];
  const scored = results.flatMap((r): ScoredCase[] => {
    const set = expected.setById[r.caseId];
    return r.score === null || set === undefined
      ? []
      : [{ caseId: r.caseId, set, layout: "", score: r.score }];
  });
  const part = (set: EvalSet): Figures =>
    figuresOf(scored.filter((c) => c.set === set));
  const all = figuresOf(scored);
  const of = (set: EvalSet): number => part(set).documents;

  const { misses, invented, readNotScored } = typedLists(scored, results);
  const setAside = results.reduce((n, r) => n + r.notRead.length, 0);
  const kinds = Object.entries(all.byKind);

  const text = [
    `## Fields of ${words.name}: the Mock AI's rules on synthetic documents (a regression check, not a measure of a model)`,
    "",
    `${String(all.fields.correct)} of ${String(all.fields.total)} fields right (${pct(all.fields.rate)}) in ${documents(all.documents)}: ${String(of("demo"))} of the 6 demo documents of customer orders that are not POs, which the PO section leaves out and this section scores, ${String(of("holdout"))} hold-out and ${String(of("chromium"))} Chromium-printed.`,
    "",
    `This figure is not independent. The Mock AI's rules for ${words.name} were written on these templates, and all the generated documents share one layout, so they differ by data only. The figure shows that the harness and the rules work and that nothing has regressed. It says nothing about how a model reads real papers, and the review, the checks across documents and the uncertain flags that the app adds after the fields are read are not part of it. A real model's figure is a person's alone, through \`pnpm eval:app --fields-by-type\`.`,
    "",
    "Promptfoo's own pass flag is not the verdict. The gate lines of this report are. The PO section above does not count these cases, and its line about documents that are not POs means they are not scored for the PO's gate.",
    "",
    notReadLine(profile, setAside),
    "",
    `${words.gate} gate: ${verdict.pass ? "PASS" : "FAIL"} (target ${pct(TARGET)} of fields, no confident wrong or invented value, every ${criticalWords(profile).toLowerCase()} right, a hold-out of ${String(expected.perSet.holdout)}, no error).`,
    ...verdict.failures.map((f) => `- ${f}`),
    "",
    ...HEAD,
    row("All documents", all),
    row("Demo", part("demo")),
    row("Hold-out", part("holdout")),
    row("Chromium-printed (not made by our generator)", part("chromium")),
    "",
    "| Field kind | Fields right |",
    "| --- | --- |",
    ...kinds.map(
      ([kind, t]) =>
        `| ${kind} | ${String(t.correct)} of ${String(t.total)} (${pct(t.rate)}) |`,
    ),
    "",
    `Documents whose number of lines differs from the truth: ${String(all.lineCountMismatches)}. Values invented for fields the truth lacks: ${String(all.invented)} (reported, not part of the headline).`,
    "",
    "### Fields not right",
    ...(misses.length === 0 ? ["None."] : misses),
    "",
    "### Invented values",
    ...(invented.length === 0 ? ["None."] : invented),
    "",
    "### Read but not scored",
    ...(readNotScored.length === 0 ? ["None."] : readNotScored),
    "",
  ].join("\n");
  return { text, pass: verdict.pass };
}
