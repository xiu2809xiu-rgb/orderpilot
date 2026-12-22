import { classifiedDocumentTypeSchema } from "@orderpilot/shared";
import { z } from "zod";
import { appReaderSchema, type AppReader } from "./app-results.js";
import {
  loadTypeCases,
  type TypeCase,
  type TypeExpectation,
} from "./type-catalogue.js";
import type { TypeResult } from "./type-gate.js";
import type { TypeSectionWords } from "./type-report.js";

// What `pnpm eval:app --types` hands over: for each non-PO document it
// uploaded to a running app, the type the app stored, or why there is none.
// It is scored with the gate and the section of `pnpm eval`, on the asked
// documents only, so a real model's figure and the Mock AI's are read alike.

const typeAppSchema = z.object({
  asked: z.array(z.string()),
  results: z.array(
    z.object({
      caseId: z.string(),
      error: z.string().nullable(),
      classification: z
        .object({
          type: classifiedDocumentTypeSchema,
          confidence: z.number().min(0).max(1),
          reader: appReaderSchema,
        })
        .nullable(),
    }),
  ),
});

export function parseTypeApp(json: string): z.infer<typeof typeAppSchema> {
  return typeAppSchema.parse(JSON.parse(json));
}

/** Each reader that read the type of at least one document, once. */
export function typeReadersOf(json: string): AppReader[] {
  const seen = new Map<string, AppReader>();
  for (const r of parseTypeApp(json).results) {
    if (r.classification === null) continue;
    const reader = r.classification.reader;
    seen.set(
      `${String(reader.mock)} ${reader.model} ${reader.promptVersion}`,
      reader,
    );
  }
  return [...seen.values()];
}

/** One result per upload. The true type is the catalogue's, never the app's. */
export function typeResultsFromApp(
  json: string,
  cases: readonly TypeCase[] = loadTypeCases(),
): TypeResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  return parseTypeApp(json).results.map((r): TypeResult => {
    const known = byId.get(r.caseId);
    const base = {
      caseId: r.caseId,
      set: known?.set ?? "fixture",
      expected: known?.expected ?? "OTHER",
    } as const;
    if (r.error !== null || r.classification === null) {
      return {
        ...base,
        given: null,
        error: r.error ?? "the app stored no type",
      };
    }
    return {
      ...base,
      given: {
        type: r.classification.type,
        confidence: r.classification.confidence,
      },
      error: null,
    };
  });
}

/**
 * Exactly the asked documents. The hold-out and the every-type rules belong to
 * the 70 of `pnpm eval`, so they are off here, and what stays is the count, the
 * errors, the accuracy and the wrong type at 0.9.
 */
export function typeAppExpectation(
  asked: readonly string[],
  cases: readonly TypeCase[] = loadTypeCases(),
): TypeExpectation {
  const byId = new Map(cases.map((c) => [c.id, c]));
  const unknown = asked.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    // A file that asks for a case the catalogue lacks would otherwise be
    // skipped by the gate and shrink the count it is scored on.
    throw new Error(
      `The results file asks for documents the catalogue does not know: ${unknown.join(", ")}.`,
    );
  }
  const known = asked.flatMap((id) => {
    const c = byId.get(id);
    return c === undefined ? [] : [c];
  });
  return {
    caseIds: asked,
    typeById: Object.fromEntries(known.map((c) => [c.id, c.expected])),
    setById: Object.fromEntries(known.map((c) => [c.id, c.set])),
    requiredTypes: [],
    holdoutPerType: {},
  };
}

export function typeAppWords(
  readers: readonly AppReader[],
  asked: number,
): TypeSectionWords {
  const [first, ...rest] = readers;
  const who =
    first === undefined
      ? "No document was given a type, so this figure says nothing about any model."
      : rest.length > 0
        ? "The app used more than one model in this run, so the figure is not one model's."
        : first.mock
          ? `The app read these documents with its Mock AI (${first.model}), so this run shows only that the command works.`
          : `The app read these documents with ${first.model}, through its gateway, data policy and daily ceiling.`;
  return {
    heading:
      "## Document types as a running app stored them (pnpm eval:app --types)",
    disclaimer: `Synthetic demo data. ${who} ${String(asked)} documents of the demo set and the fixtures, none of them a PO: a figure for these documents, not for real ones.`,
    scope: [
      "The accuracy line is 95% as for the fields, and any wrong type at 0.9 confidence or more fails it. The hold-out and every-type rules of `pnpm eval` do not apply to these documents.",
    ],
  };
}
