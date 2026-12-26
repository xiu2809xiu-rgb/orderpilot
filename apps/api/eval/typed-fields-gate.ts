import {
  figuresOf,
  TARGET,
  type EvalSet,
  type GateVerdict,
  type ScoredCase,
} from "./accuracy-report.js";
import type { DocumentScore } from "./accuracy-scorer.js";
import type { FieldProfile } from "./field-profile.js";
import { NO_RESULTS, silentPassFailures } from "./silent-pass.js";
import type {
  TypedExpectation,
  TypedFieldType,
} from "./typed-fields-catalogue.js";

// The gate of the field figure of one type: a PI, an invoice or a packing list
// (#632). It is AccuracyGate's rules (ADR 0093, decision 3) over the type's own
// documents, with the type's own match-critical keys, a count for each set, and
// the type and set of each case taken from the catalogue and never from the
// result. AccuracyGate itself is not edited, so the PO's text cannot move.

/** What came back for one typed-field case: a score, or the reason there is none. */
export interface TypedResult {
  readonly caseId: string;
  /** The type and set the result says it was scored as. Checked, never trusted. */
  readonly type: TypedFieldType;
  readonly set: EvalSet;
  readonly score: DocumentScore | null;
  /** The ids of the truth that were set aside as not read. */
  readonly notRead: readonly string[];
  /** The ids a reader gave a value for among the keys not read yet. */
  readonly readNotScored: readonly string[];
  readonly error: string | null;
}

const percent = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

const SET_WORDS: Readonly<Record<EvalSet, string>> = {
  demo: "demo set",
  holdout: "hold-out",
  chromium: "Chromium set",
};

/** The names of the match-critical keys of a type, for the sentence that fails them. */
const CRITICAL_WORDS: Readonly<Record<string, string>> = {
  "lines.partNumber": "part number",
  "lines.quantity": "quantity",
  "lines.unitPrice": "unit price",
  currency: "currency",
};

export function criticalWords(profile: FieldProfile): string {
  const names = [
    "lines.partNumber",
    "lines.quantity",
    "lines.unitPrice",
    "currency",
  ]
    .filter((k) => profile.critical.has(k))
    .map((k) => CRITICAL_WORDS[k] ?? k);
  const head = names.slice(0, -1).join(", ");
  const text =
    names.length < 2 ? names.join("") : `${head} and ${names.at(-1) ?? ""}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export class TypedFieldsGate {
  constructor(
    private readonly profile: FieldProfile,
    private readonly target: number = TARGET,
    /**
     * The Chromium rate is `pnpm eval`'s: a run of a running app uploads no
     * Chromium page, so it asks for none and turns the rule off.
     */
    private readonly rules: { readonly chromium: boolean } = { chromium: true },
  ) {}

  check(
    results: readonly TypedResult[],
    expected: TypedExpectation,
  ): GateVerdict {
    if (results.length === 0) {
      return { pass: false, failures: [NO_RESULTS] };
    }
    const type = expected.type;
    const failures = silentPassFailures(
      results.map((r) => ({
        caseId: r.caseId,
        failure: r.error ?? (r.score === null ? "no score" : null),
      })),
      expected.caseIds,
    );

    // The catalogue knows the type and the set of each case. A result that
    // claims another could move itself into a set that has a lower bar.
    const untrue = results.filter(
      (r) =>
        r.type !== type ||
        (expected.setById[r.caseId] !== undefined &&
          expected.setById[r.caseId] !== r.set),
    );
    if (untrue.length > 0) {
      failures.push(
        `Results that name another type or set than the catalogue: ${untrue
          .map(
            (r) =>
              `${r.caseId} says ${r.type} in the ${r.set} set, the catalogue says ${type} in the ${expected.setById[r.caseId] ?? "no"} set`,
          )
          .join("; ")}.`,
      );
    }

    // Counted from the catalogue's own cases and written as numbers, so a
    // short folder cannot lower its own bar. A case that a result moved to
    // another set is caught above, so one fault gives one sentence.
    for (const set of ["demo", "holdout", "chromium"] as const) {
      const n = [...new Set(expected.caseIds)].filter(
        (id) => expected.setById[id] === set,
      ).length;
      if (n !== expected.perSet[set]) {
        failures.push(
          `The ${SET_WORDS[set]} has ${String(n)} ${type} documents, not ${String(expected.perSet[set])}.`,
        );
      }
    }

    const scored = results.flatMap((r): ScoredCase[] => {
      const set = expected.setById[r.caseId];
      return r.score === null || set === undefined
        ? []
        : [{ caseId: r.caseId, set, layout: "", score: r.score }];
    });
    const generated = figuresOf(scored.filter((c) => c.set !== "chromium"));
    const chromium = figuresOf(scored.filter((c) => c.set === "chromium"));
    const all = figuresOf(scored);

    if (generated.fields.total === 0 || generated.fields.rate < this.target) {
      failures.push(
        `Field match rate on the demo and hold-out ${type} documents is ${percent(generated.fields.rate)}, under the ${percent(this.target)} target.`,
      );
    }
    if (
      this.rules.chromium &&
      (chromium.fields.total === 0 || chromium.fields.rate < this.target)
    ) {
      failures.push(
        `Field match rate on the Chromium-printed ${type} is ${percent(chromium.fields.rate)}, under the ${percent(this.target)} target.`,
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
        `${criticalWords(this.profile)} are ${String(all.critical.correct)} right of ${String(all.critical.total)}. All must be right.`,
      );
    }
    return { pass: failures.length === 0, failures };
  }
}
