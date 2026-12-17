import { z } from "zod";
import type { CaseResult } from "./accuracy-report.js";
import type { DocumentScore } from "./accuracy-scorer.js";
import { loadCases } from "./eval-catalogue.js";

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

/** Turns promptfoo's results into one result per case. It reads only the case id, the output and the error. */
export function resultsOf(json: string): CaseResult[] {
  const parsed = resultsSchema.parse(JSON.parse(json));
  const byId = new Map(loadCases().map((c) => [c.id, c]));
  return parsed.results.results.map((r): CaseResult => {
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
