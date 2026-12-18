import type { DocumentScore } from "./accuracy-scorer.js";

// The figures of one run, and the gate over them (ADR 0093). The gate lives in
// our code and not in promptfoo's pass-rate threshold, so what fails a run is
// written down, tested, and cannot be moved by a setting of someone else's tool.

export type EvalSet = "demo" | "holdout" | "chromium";

/** A scored document and where it came from. */
export interface ScoredCase {
  readonly caseId: string;
  readonly set: EvalSet;
  /** The layout of the template, or "chromium" for the one PO our generator did not make. */
  readonly layout: string;
  readonly score: DocumentScore;
}

/** A tally of fields: how many the truth holds, and how many were right. */
export interface Tally {
  readonly total: number;
  readonly correct: number;
  /** correct / total, or 0 when the truth holds none. */
  readonly rate: number;
}

const tally = (total: number, correct: number): Tally => ({
  total,
  correct,
  rate: total === 0 ? 0 : correct / total,
});

export interface Figures {
  readonly documents: number;
  readonly documentsCorrect: number;
  /** Field-level exact match over every field the truth holds: the headline. */
  readonly fields: Tally;
  /** The same figure per document, then averaged, so one long PO cannot carry it. */
  readonly perDocumentMean: number;
  readonly required: Tally;
  readonly critical: Tally;
  /** The same four match-critical fields, per field kind of the truth. */
  readonly byKind: Readonly<Record<string, Tally>>;
  /** A wrong value on a field the truth holds, given at 0.9 or more. */
  readonly wrongAtNinety: number;
  /** A value on a field the truth lacks, given at 0.9 or more. */
  readonly inventedAtNinety: number;
  /** A value on a field the truth lacks, at any confidence. Reported, not part of the headline. */
  readonly invented: number;
  /** Documents whose number of lines differs from the truth's. */
  readonly lineCountMismatches: number;
}

export function figuresOf(cases: readonly ScoredCase[]): Figures {
  const fields = cases.flatMap((c) => c.score.fields);
  const share = (rows: typeof fields): Tally =>
    tally(rows.length, rows.filter((f) => f.verdict === "correct").length);
  const kinds = [...new Set(fields.map((f) => f.kind))].sort();
  const perDocument = cases.map((c) => {
    const own = c.score.fields;
    return own.length === 0
      ? 0
      : own.filter((f) => f.verdict === "correct").length / own.length;
  });
  return {
    documents: cases.length,
    documentsCorrect: cases.filter((c) => c.score.documentCorrect).length,
    fields: share(fields),
    perDocumentMean:
      perDocument.length === 0
        ? 0
        : perDocument.reduce((sum, rate) => sum + rate, 0) / perDocument.length,
    required: share(fields.filter((f) => f.required)),
    critical: share(fields.filter((f) => f.critical)),
    byKind: Object.fromEntries(
      kinds.map((kind) => [kind, share(fields.filter((f) => f.kind === kind))]),
    ),
    wrongAtNinety: fields.filter((f) => f.wrongAtNinety).length,
    inventedAtNinety: cases
      .flatMap((c) => c.score.invented)
      .filter((i) => i.confident).length,
    invented: cases.flatMap((c) => c.score.invented).length,
    lineCountMismatches: cases.filter(
      (c) => c.score.givenLineCount !== c.score.truthLineCount,
    ).length,
  };
}

/** What a run must contain, written down before it runs. */
export interface Expectation {
  /** Every case id that must come back, once. */
  readonly caseIds: readonly string[];
  /** The hold-out layouts and how many documents each must have. */
  readonly holdoutPerLayout: number;
  readonly layouts: readonly string[];
}

/** What came back for one case: a score, or the reason there is none. */
export interface CaseResult {
  readonly caseId: string;
  readonly set: EvalSet;
  readonly layout: string;
  readonly score: DocumentScore | null;
  readonly error: string | null;
}

export const TARGET = 0.95;

export interface GateVerdict {
  readonly pass: boolean;
  /** One plain sentence for each rule that failed. Empty when the gate passes. */
  readonly failures: readonly string[];
}

export class AccuracyGate {
  constructor(private readonly target: number = TARGET) {}

  check(results: readonly CaseResult[], expected: Expectation): GateVerdict {
    const failures: string[] = [];
    if (results.length === 0) {
      return { pass: false, failures: ["The run returned no results."] };
    }

    // The silent ways to pass: a case that never ran leaves the figure as it was.
    const seen = new Map<string, number>();
    for (const r of results) seen.set(r.caseId, (seen.get(r.caseId) ?? 0) + 1);
    const missing = expected.caseIds.filter((id) => !seen.has(id));
    const repeated = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
    const unknown = [...seen.keys()].filter(
      (id) => !expected.caseIds.includes(id),
    );
    if (results.length !== expected.caseIds.length) {
      failures.push(
        `The run returned ${String(results.length)} results but ${String(expected.caseIds.length)} were expected.`,
      );
    }
    if (missing.length > 0) {
      failures.push(`No result for: ${missing.join(", ")}.`);
    }
    if (repeated.length > 0) {
      failures.push(`More than one result for: ${repeated.join(", ")}.`);
    }
    if (unknown.length > 0) {
      failures.push(
        `Results for cases that were not asked for: ${unknown.join(", ")}.`,
      );
    }
    const errored = results.filter((r) => r.error !== null || r.score === null);
    if (errored.length > 0) {
      failures.push(
        `${String(errored.length)} cases ended in an error and count as failed: ${errored
          .map((r) => `${r.caseId} (${r.error ?? "no score"})`)
          .join("; ")}.`,
      );
    }

    for (const layout of expected.layouts) {
      const n = results.filter(
        (r) => r.set === "holdout" && r.layout === layout,
      ).length;
      if (n !== expected.holdoutPerLayout) {
        failures.push(
          `The hold-out has ${String(n)} ${layout} documents, not ${String(expected.holdoutPerLayout)}.`,
        );
      }
    }

    const scored = results.flatMap((r): ScoredCase[] =>
      r.score === null
        ? []
        : [{ caseId: r.caseId, set: r.set, layout: r.layout, score: r.score }],
    );
    const generated = figuresOf(scored.filter((c) => c.set !== "chromium"));
    const chromium = figuresOf(scored.filter((c) => c.set === "chromium"));
    const all = figuresOf(scored);
    const percent = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

    if (generated.fields.total === 0 || generated.fields.rate < this.target) {
      failures.push(
        `Field match rate on the demo and hold-out documents is ${percent(generated.fields.rate)}, under the ${percent(this.target)} target.`,
      );
    }
    if (chromium.fields.total === 0 || chromium.fields.rate < this.target) {
      failures.push(
        `Field match rate on the Chromium-printed PO is ${percent(chromium.fields.rate)}, under the ${percent(this.target)} target.`,
      );
    }
    if (all.wrongAtNinety > 0) {
      failures.push(
        `${String(all.wrongAtNinety)} wrong values were given at 0.9 confidence or more. None may be.`,
      );
    }
    if (all.inventedAtNinety > 0) {
      failures.push(
        `${String(all.inventedAtNinety)} values were invented for fields the truth lacks, at 0.9 confidence or more. None may be.`,
      );
    }
    if (all.critical.total === 0 || all.critical.correct < all.critical.total) {
      failures.push(
        `Part number, quantity, unit price and currency are ${String(all.critical.correct)} right of ${String(all.critical.total)}. All must be right.`,
      );
    }
    return { pass: failures.length === 0, failures };
  }
}
