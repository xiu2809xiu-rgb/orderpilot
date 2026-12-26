import { classifiedDocumentTypeSchema } from "@orderpilot/shared";
import { z } from "zod";
import { rowsOf } from "./results-reader.js";
import { loadTypeCases, type TypeCase } from "./type-catalogue.js";
import type { TypeResult } from "./type-gate.js";

// Reads the type cases out of promptfoo's results file, the counterpart of
// resultsOf for the fields. It keeps the rows whose id starts `types/` and
// nothing else, and it takes the set from the catalogue, as resultsOf does.

const bodySchema = z.object({
  caseId: z.string(),
  kind: z.literal("type"),
  expected: classifiedDocumentTypeSchema,
  given: z.object({
    type: classifiedDocumentTypeSchema,
    confidence: z.number().min(0).max(1),
  }),
});

/** Turns promptfoo's results into one result per type case. */
export function typeResultsOf(
  json: string,
  cases: readonly TypeCase[] = loadTypeCases(),
): TypeResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return rowsOf(json, "types").map((r): TypeResult => {
    const caseId = r.vars?.caseId ?? "(unknown)";
    const known = byId.get(caseId);
    const base = {
      caseId,
      set: known?.set ?? "fixture",
      // Only the gate reads this, and it compares it with the catalogue's.
      expected: known?.expected ?? "OTHER",
    } as const;
    const failure =
      r.response?.error ??
      (r.failureReason === 2 ? (r.error ?? "the provider failed") : null);
    if (failure !== null && failure !== "") {
      return { ...base, given: null, error: failure };
    }
    const output = r.response?.output;
    try {
      const body = bodySchema.parse(
        JSON.parse(typeof output === "string" ? output : ""),
      );
      if (body.caseId !== caseId)
        throw new Error("the output is for another case");
      return {
        ...base,
        expected: body.expected,
        given: body.given,
        error: null,
      };
    } catch (error) {
      return {
        ...base,
        given: null,
        error: `unreadable output (${error instanceof Error ? error.message.slice(0, 80) : "unknown"})`,
      };
    }
  });
}
