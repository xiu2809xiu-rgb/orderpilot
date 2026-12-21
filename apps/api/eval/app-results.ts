import { z } from "zod";
import type { CaseResult } from "./accuracy-report.js";
import { AccuracyScorer } from "./accuracy-scorer.js";
import { loadCases } from "./eval-catalogue.js";

// What `pnpm eval:app` hands over: for each document it uploaded to the running
// app, the fields the app stored, or the reason it has none. This turns them
// into scored results with the one scorer, so a real model is judged by the
// same rules as the mock.

/** Who read a document's fields, as the app's fields response says. */
export const appReaderSchema = z.object({
  mock: z.boolean(),
  model: z.string(),
  promptVersion: z.string(),
});
export type AppReader = z.infer<typeof appReaderSchema>;

const appResultsSchema = z.object({
  // The documents the script asked for, so a dropped one is caught.
  asked: z.array(z.string()),
  holdoutAsked: z.number().int().min(0),
  results: z.array(
    z.object({
      caseId: z.string(),
      error: z.string().nullable(),
      // Null when the document has no fields to read.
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

export function parseApp(json: string): z.infer<typeof appResultsSchema> {
  return appResultsSchema.parse(JSON.parse(json));
}

/** Each reader that read at least one document of the run, once. */
export function readersOf(json: string): AppReader[] {
  const seen = new Map<string, AppReader>();
  for (const r of parseApp(json).results) {
    if (r.reader === null) continue;
    seen.set(
      `${String(r.reader.mock)} ${r.reader.model} ${r.reader.promptVersion}`,
      r.reader,
    );
  }
  return [...seen.values()];
}

export function resultsFromApp(json: string): CaseResult[] {
  const parsed = parseApp(json);
  const byId = new Map(loadCases().map((c) => [c.id, c]));
  const scorer = new AccuracyScorer();
  return parsed.results.map((r): CaseResult => {
    const known = byId.get(r.caseId);
    const base = {
      caseId: r.caseId,
      set: known?.set ?? "demo",
      layout: known?.layout ?? "unknown",
    } as const;
    if (known === undefined) {
      return { ...base, score: null, error: "not a case of the harness" };
    }
    if (r.error !== null) return { ...base, score: null, error: r.error };
    return {
      ...base,
      score: scorer.scoreDocument(known.truth, r.fields),
      error: null,
    };
  });
}
