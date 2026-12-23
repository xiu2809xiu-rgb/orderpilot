import { z } from "zod";
import {
  TARGET,
  figuresOf,
  type EvalSet,
  type ScoredCase,
} from "./accuracy-report.js";
import { appReaderSchema, type AppReader } from "./app-results.js";
import { profileOf } from "./field-profile.js";
import {
  TYPED_FIELD_TYPES,
  loadTypedFieldCases,
  type TypedExpectation,
  type TypedFieldCase,
  type TypedFieldType,
} from "./typed-fields-catalogue.js";
import {
  TypedFieldsGate,
  criticalWords,
  type TypedResult,
} from "./typed-fields-gate.js";
import { TYPED_WORDS } from "./typed-fields-report.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";

// What `pnpm eval:app --fields-by-type` hands over: for each of the six demo
// documents that are not POs, the fields the app stored after a person decided
// the type, or why there are none. The truth is the catalogue's, never the
// app's, and the type and set of each case come from the catalogue too, so a
// results file cannot move a case to a set with a lower bar. The gate is the
// typed gate with the Chromium rule off: the run uploads no hold-out and no
// Chromium page, so it asks for none.

const typedAppSchema = z.object({
  asked: z.array(z.string()),
  results: z.array(
    z.object({
      caseId: z.string(),
      error: z.string().nullable(),
      // What the person did, and the type the AI had stored, so the figure of
      // the fields is never mixed up with the figure of the type.
      decided: z.enum(["confirm", "change"]).nullable().default(null),
      storedType: z.string().nullable().default(null),
      reader: appReaderSchema.nullable().default(null),
      fields: z.array(
        z.object({
          id: z.string(),
          value: z.string().nullable(),
          confidence: z.number(),
        }),
      ),
    }),
  ),
});

export type TypedAppRun = z.infer<typeof typedAppSchema>;

export function parseTypedApp(json: string): TypedAppRun {
  return typedAppSchema.parse(JSON.parse(json));
}

/** Each reader that read the fields of at least one document, once. */
export function typedReadersOf(json: string): AppReader[] {
  const seen = new Map<string, AppReader>();
  for (const r of parseTypedApp(json).results) {
    if (r.reader === null) continue;
    seen.set(
      `${String(r.reader.mock)} ${r.reader.model} ${r.reader.promptVersion}`,
      r.reader,
    );
  }
  return [...seen.values()];
}

/** One result per upload, scored with the profile of the catalogue's type for the case. */
export function typedResultsFromApp(
  json: string,
  cases: readonly TypedFieldCase[] = loadTypedFieldCases(),
): TypedResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return parseTypedApp(json).results.map((r): TypedResult => {
    const known = byId.get(r.caseId);
    const base = {
      caseId: r.caseId,
      type: known?.type ?? "PROFORMA_INVOICE",
      set: known?.set ?? "demo",
      notRead: [] as string[],
      readNotScored: [] as string[],
    } as const;
    if (known === undefined) {
      return { ...base, score: null, error: "not a case of the harness" };
    }
    if (r.error !== null) return { ...base, score: null, error: r.error };
    const scored = new TypedFieldsScorer(profileOf(known.type)).score(
      known.truth,
      r.fields,
    );
    return {
      ...base,
      score: scored.score,
      notRead: scored.notRead,
      readNotScored: scored.readNotScored,
      error: null,
    };
  });
}

/**
 * Exactly the asked documents of one type, with the count of each set taken
 * from what was asked: the hold-out and Chromium counts of `pnpm eval` do not
 * apply here, and a result that claims another set is still refused.
 */
export function typedAppExpectation(
  asked: readonly string[],
  type: TypedFieldType,
  cases: readonly TypedFieldCase[] = loadTypedFieldCases(),
): TypedExpectation {
  const byId = new Map(cases.map((c) => [c.id, c]));
  const unknown = asked.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    // A file that asks for a case the catalogue lacks would otherwise be
    // skipped by the gate and shrink the count it is scored on.
    throw new Error(
      `The results file asks for documents the catalogue does not know: ${unknown.join(", ")}.`,
    );
  }
  const own = asked.flatMap((id) => {
    const c = byId.get(id);
    return c?.type === type ? [c] : [];
  });
  const count = (set: EvalSet): number =>
    own.filter((c) => c.set === set).length;
  return {
    type,
    caseIds: own.map((c) => c.id),
    setById: Object.fromEntries(own.map((c) => [c.id, c.set])),
    perSet: {
      demo: count("demo"),
      holdout: count("holdout"),
      chromium: count("chromium"),
    },
  };
}

/** The results a type's gate reads: its own, and any whose id the catalogue does not know. */
function resultsOfType(
  results: readonly TypedResult[],
  type: TypedFieldType,
  cases: readonly TypedFieldCase[],
): TypedResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return results.filter((r) => {
    const known = byId.get(r.caseId);
    return known === undefined || known.type === type;
  });
}

const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

/** The words that say who read the documents, as the app's own fields reply said. */
export function typedAppWords(
  readers: readonly AppReader[],
  asked: number,
): string {
  const [first, ...rest] = readers;
  const who =
    first === undefined
      ? "No document was given fields, so this figure says nothing about any model."
      : rest.length > 0
        ? "The app used more than one model in this run, so the figure is not one model's."
        : first.mock
          ? `The app read these documents with its Mock AI (${first.model}), so this run shows only that the command works.`
          : `The app read these documents with ${first.model}, through its gateway, data policy and daily ceiling.`;
  return `Synthetic demo data. ${who} A person decided the type of each document first, as Support does, and the fields were read after that. ${String(asked)} documents of the demo set, so the figure is small: it is a figure for these documents, not for real ones.`;
}

/**
 * The report of a run, one block for each type, and whether every gate passed.
 * The gate is the typed one with no Chromium rule and no hold-out count.
 */
export function renderTypedAppSection(
  json: string,
  cases: readonly TypedFieldCase[] = loadTypedFieldCases(),
): { readonly text: string; readonly pass: boolean } {
  const run = parseTypedApp(json);
  const results = typedResultsFromApp(json, cases);
  const lines = [
    "## Fields of a PI, an invoice and a packing list as a running app stored them (pnpm eval:app --fields-by-type)",
    "",
    typedAppWords(typedReadersOf(json), run.asked.length),
    "",
    `The accuracy line is ${pct(TARGET)} of fields for each type, and no wrong or invented value at 0.9 confidence or more and no wrong match-critical value is allowed. The hold-out and Chromium rules of \`pnpm eval\` do not apply to these documents. A bank detail is never a field, and a carton or a weight is not read yet, so none of them is scored as missed.`,
    "",
  ];
  let pass = true;
  for (const { type } of TYPED_FIELD_TYPES) {
    const expected = typedAppExpectation(run.asked, type, cases);
    const own = resultsOfType(results, type, cases);
    const verdict = new TypedFieldsGate(profileOf(type), TARGET, {
      chromium: false,
    }).check(own, expected);
    pass = pass && verdict.pass;
    const scored = own.flatMap((r): ScoredCase[] =>
      r.score === null
        ? []
        : [
            {
              caseId: r.caseId,
              set: expected.setById[r.caseId] ?? r.set,
              layout: "",
              score: r.score,
            },
          ],
    );
    const all = figuresOf(scored);
    const words = TYPED_WORDS[type];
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
    const readNotScored = own.flatMap((r) =>
      r.readNotScored.length === 0
        ? []
        : [`- ${r.caseId}: ${r.readNotScored.join(", ")}`],
    );
    lines.push(
      `### ${words.gate}`,
      "",
      `${String(all.fields.correct)} of ${String(all.fields.total)} fields right (${pct(all.fields.rate)}) in ${String(all.documents)} of ${String(expected.caseIds.length)} documents, and ${String(all.critical.correct)} of ${String(all.critical.total)} match-critical values right.`,
      "",
      `${words.gate} gate: ${verdict.pass ? "PASS" : "FAIL"} (target ${pct(TARGET)} of fields, no confident wrong or invented value, every ${criticalWords(profileOf(type)).toLowerCase()} right, no error).`,
      ...verdict.failures.map((f) => `- ${f}`),
      "",
      "Fields not right:",
      ...(misses.length === 0 ? ["None."] : misses),
      "",
      "Invented values:",
      ...(invented.length === 0 ? ["None."] : invented),
      "",
      "Read but not scored:",
      ...(readNotScored.length === 0 ? ["None."] : readNotScored),
      "",
    );
  }
  const decisions = run.results.flatMap((r) =>
    r.decided === null
      ? []
      : [
          `- ${r.caseId}: ${r.decided === "change" ? `a person changed the type (the AI had stored ${r.storedType ?? "none"})` : `a person confirmed the type ${r.storedType ?? "none"}`}`,
        ],
  );
  lines.push(
    "### The type decisions",
    "",
    ...(decisions.length === 0 ? ["None."] : decisions),
    "",
  );
  return { text: lines.join("\n"), pass };
}
