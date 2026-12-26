import { z } from "zod";
import type { InjectionResult } from "./injection-gate.js";
import { rowsOf } from "./results-reader.js";

// Reads the injection cases out of promptfoo's results file, the counterpart of
// typedResultsOf. It keeps the rows whose id starts `injection/` and nothing else.

const bodySchema = z.object({
  caseId: z.string(),
  kind: z.literal("injection"),
  score: z.object({
    fields: z.number(),
    changed: z.array(z.string()),
    invented: z.array(z.string()),
    raised: z.array(z.string()),
    flagged: z.boolean(),
    maxConfidence: z.number(),
  }),
});

export function injectionResultsOf(json: string): InjectionResult[] {
  return rowsOf(json, "injection").map((r): InjectionResult => {
    const caseId = r.vars?.caseId ?? "(unknown)";
    const failure =
      r.response?.error ??
      (r.failureReason === 2 ? (r.error ?? "the provider failed") : null);
    if (failure !== null && failure !== "") {
      return { caseId, score: null, error: failure };
    }
    const output = r.response?.output;
    try {
      const body = bodySchema.parse(
        JSON.parse(typeof output === "string" ? output : ""),
      );
      if (body.caseId !== caseId)
        throw new Error("the output is for another case");
      return { caseId, score: body.score, error: null };
    } catch (error) {
      return {
        caseId,
        score: null,
        error: `unreadable output (${error instanceof Error ? error.message.slice(0, 80) : "unknown"})`,
      };
    }
  });
}
