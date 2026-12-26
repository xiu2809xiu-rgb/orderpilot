import {
  CLASSIFIED_DOCUMENT_TYPES,
  CONFIDENCE_HIGH,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import type { GateVerdict } from "./accuracy-report.js";
import type { TypeExpectation, TypeSet } from "./type-catalogue.js";
import { TypeScorer, type ScoredTypeCase } from "./type-scorer.js";

// The gate of the document-type figure (ADR 0097), beside the field gate and
// built the same way: it fails on every silent way to pass, then on the figure.
// The true type of each case is the catalogue's, never the result's, so a
// provider cannot mark its own homework.

/** What came back for one type case: a type and how sure, or the reason there is none. */
export interface TypeResult {
  readonly caseId: string;
  readonly set: TypeSet;
  /** The true type the result says it was scored against. Checked, never trusted. */
  readonly expected: ClassifiedDocumentType;
  readonly given: {
    readonly type: ClassifiedDocumentType;
    readonly confidence: number;
  } | null;
  readonly error: string | null;
}

/** The same 95% as the fields: a measure of the rules' own regressions, with a person's yes. */
export const TYPE_TARGET = 0.95;

const percent = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

export class TypeGate {
  constructor(private readonly target: number = TYPE_TARGET) {}

  check(
    results: readonly TypeResult[],
    expected: TypeExpectation,
  ): GateVerdict {
    const failures: string[] = [];
    if (results.length === 0) {
      return { pass: false, failures: ["The run returned no results."] };
    }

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

    const errored = results.filter((r) => r.error !== null || r.given === null);
    if (errored.length > 0) {
      failures.push(
        `${String(errored.length)} cases ended in an error and count as failed: ${errored
          .map((r) => `${r.caseId} (${r.error ?? "no type"})`)
          .join("; ")}.`,
      );
    }

    const untrue = results.filter(
      (r) =>
        expected.typeById[r.caseId] !== undefined &&
        expected.typeById[r.caseId] !== r.expected,
    );
    if (untrue.length > 0) {
      failures.push(
        `Results that name another true type than the catalogue: ${untrue
          .map(
            (r) =>
              `${r.caseId} says ${r.expected}, the catalogue says ${String(expected.typeById[r.caseId])}`,
          )
          .join("; ")}.`,
      );
    }

    // Counted by the catalogue's truth, so a result cannot hide a missing type.
    const trueTypeOf = (r: TypeResult): ClassifiedDocumentType | undefined =>
      expected.typeById[r.caseId];
    for (const type of expected.requiredTypes) {
      if (!results.some((r) => trueTypeOf(r) === type)) {
        failures.push(`No document of type ${type} among the results.`);
      }
    }
    for (const type of CLASSIFIED_DOCUMENT_TYPES) {
      const want = expected.holdoutPerType[type];
      if (want === undefined) continue;
      const n = results.filter(
        (r) =>
          expected.setById[r.caseId] === "holdout" && trueTypeOf(r) === type,
      ).length;
      if (n !== want) {
        failures.push(
          `The hold-out has ${String(n)} ${type} documents, not ${String(want)}.`,
        );
      }
    }

    const read = results.flatMap((r): ScoredTypeCase[] => {
      const truth = trueTypeOf(r);
      return r.given === null || truth === undefined
        ? []
        : [
            {
              id: r.caseId,
              set: r.set,
              expected: truth,
              given: r.given.type,
              confidence: r.given.confidence,
            },
          ];
    });
    const figures = new TypeScorer().score(read);
    if (figures.total === 0 || figures.accuracy < this.target) {
      failures.push(
        `Document type accuracy is ${percent(figures.accuracy)} (${String(figures.right)} of ${String(figures.total)}), under the ${percent(this.target)} target.`,
      );
    }
    if (figures.wrongAtNinety.length > 0) {
      failures.push(
        `${String(figures.wrongAtNinety.length)} wrong types were given at ${String(CONFIDENCE_HIGH)} confidence or more: ${figures.wrongAtNinety.join(", ")}. None may be.`,
      );
    }
    return { pass: failures.length === 0, failures };
  }
}
