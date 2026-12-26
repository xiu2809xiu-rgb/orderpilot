import { z } from "zod";
import type { CaseResult } from "./accuracy-report.js";
import type { DocumentScore } from "./accuracy-scorer.js";
import { loadCases, type EvalCase } from "./eval-catalogue.js";
import { TYPE_ID_PREFIX } from "./type-catalogue.js";
import { INJECTION_ID_PREFIX } from "./injection-documents.js";
import { TYPED_ID_PREFIX } from "./typed-fields-catalogue.js";

// Reads promptfoo's results file and keeps only what the gate needs: the case
// id, the provider's output and whether the provider failed. It does not lean
// on the rest of promptfoo's report shape.

const outputSchema = z.object({
  caseId: z.string(),
  set: z.enum(["demo", "holdout", "chromium"]),
  layout: z.string(),
  score: z.custom<DocumentScore>(
    (v) => typeof v === "object" && v !== null && "fields" in v,
  ),
});

const resultsSchema = z.object({
  results: z.object({
    results: z.array(
      z.object({
        vars: z.object({ caseId: z.string() }).partial().optional(),
        error: z.string().nullish(),
        // 0 none, 1 an assertion failed, 2 the provider or the run failed.
        failureReason: z.number().optional(),
        response: z
          .object({
            output: z.unknown().optional(),
            error: z.string().nullish(),
          })
          .nullish(),
      }),
    ),
  }),
});

/** The kinds of case in one promptfoo run. */
export type RowKind = "po" | "types" | "typed" | "injection";

/**
 * Which kind a case id is, by its prefix with the trailing slash. An id that
 * starts with none of them is a PO's, so an unknown id still lands in the PO gate
 * and fails it as not asked for: `typed-fields` and `injection-x/` are such ids.
 */
export function kindOf(caseId: string): RowKind {
  if (caseId.startsWith(TYPE_ID_PREFIX)) return "types";
  if (caseId.startsWith(TYPED_ID_PREFIX)) return "typed";
  if (caseId.startsWith(INJECTION_ID_PREFIX)) return "injection";
  return "po";
}

/** The promptfoo rows of one kind of case, before anything is read from their output. */
export function rowsOf(json: string, kind: RowKind) {
  return resultsSchema
    .parse(JSON.parse(json))
    .results.results.filter((r) => kindOf(r.vars?.caseId ?? "") === kind);
}

/**
 * Turns promptfoo's results into one result per field case. It reads only the
 * case id, the output and the error. The type cases of the document-type figure
 * share the run and are dropped here, before the output schema sees them: a
 * type body would fail it as an unreadable output, and the field gate would
 * count 70 unknown cases (typeResultsOf reads them).
 */
export function resultsOf(
  json: string,
  cases: readonly EvalCase[] = loadCases(),
): CaseResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return rowsOf(json, "po").map((r): CaseResult => {
    const caseId = r.vars?.caseId ?? "(unknown)";
    const known = byId.get(caseId);
    const base = {
      caseId,
      set: known?.set ?? "demo",
      layout: known?.layout ?? "unknown",
    } as const;
    // A document that failed its assertion is a scored document, not an error.
    const failure =
      r.response?.error ??
      (r.failureReason === 2 ? (r.error ?? "the provider failed") : null);
    if (failure !== null && failure !== "") {
      return { ...base, score: null, error: failure };
    }
    const output = r.response?.output;
    try {
      const text = typeof output === "string" ? output : "";
      const body = outputSchema.parse(JSON.parse(text));
      if (body.caseId !== caseId)
        throw new Error("the output is for another case");
      return { ...base, score: body.score, error: null };
    } catch (error) {
      return {
        ...base,
        score: null,
        error: `unreadable output (${error instanceof Error ? error.message.slice(0, 80) : "unknown"})`,
      };
    }
  });
}
