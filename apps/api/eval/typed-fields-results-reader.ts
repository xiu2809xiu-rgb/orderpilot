import { z } from "zod";
import type { DocumentScore } from "./accuracy-scorer.js";
import { rowsOf } from "./results-reader.js";
import {
  loadTypedFieldCases,
  type TypedFieldCase,
  type TypedFieldType,
} from "./typed-fields-catalogue.js";
import type { TypedResult } from "./typed-fields-gate.js";

// Reads the typed-field cases out of promptfoo's results file, the counterpart
// of resultsOf for the POs and typeResultsOf for the types. It keeps the rows
// whose id starts `typed-fields/` and nothing else. What a body says about its
// own type and set is kept so that the gate can check it against the catalogue.

const bodySchema = z.object({
  caseId: z.string(),
  kind: z.literal("typed-fields"),
  type: z.enum(["PROFORMA_INVOICE", "SALES_INVOICE", "PACKING_LIST"]),
  set: z.enum(["demo", "holdout", "chromium"]),
  score: z.custom<DocumentScore>(
    (v) => typeof v === "object" && v !== null && "fields" in v,
  ),
  notRead: z.array(z.string()),
  readNotScored: z.array(z.string()),
});

/**
 * Turns promptfoo's results into one result per typed case of one type. A row
 * whose id the catalogue gives to another type is left to that type's gate. A
 * row whose id the catalogue does not know goes to every type's gate, which
 * fails it as not asked for.
 */
export function typedResultsOf(
  json: string,
  type: TypedFieldType,
  cases: readonly TypedFieldCase[] = loadTypedFieldCases(),
): TypedResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return rowsOf(json, "typed").flatMap((r): TypedResult[] => {
    const caseId = r.vars?.caseId ?? "(unknown)";
    const known = byId.get(caseId);
    if (known !== undefined && known.type !== type) return [];
    const base = {
      caseId,
      type: known?.type ?? type,
      set: known?.set ?? "demo",
      notRead: [] as string[],
      readNotScored: [] as string[],
    } as const;
    const failure =
      r.response?.error ??
      (r.failureReason === 2 ? (r.error ?? "the provider failed") : null);
    if (failure !== null && failure !== "") {
      return [{ ...base, score: null, error: failure }];
    }
    const output = r.response?.output;
    try {
      const body = bodySchema.parse(
        JSON.parse(typeof output === "string" ? output : ""),
      );
      if (body.caseId !== caseId)
        throw new Error("the output is for another case");
      return [
        {
          caseId,
          type: body.type,
          set: body.set,
          score: body.score,
          notRead: body.notRead,
          readNotScored: body.readNotScored,
          error: null,
        },
      ];
    } catch (error) {
      return [
        {
          ...base,
          score: null,
          error: `unreadable output (${error instanceof Error ? error.message.slice(0, 80) : "unknown"})`,
        },
      ];
    }
  });
}
