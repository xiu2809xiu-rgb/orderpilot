import {
  AccuracyScorer,
  type DocumentScore,
  type GivenField,
  type TruthEntry,
} from "./accuracy-scorer.js";
import type { FieldProfile } from "./field-profile.js";

// The scorer of a PI, an invoice or a packing list (#632): the one scorer of
// ADR 0093 with the type's profile, and the keys the harness sets aside.
// The truth files hold keys the app has no field for (a PI's bank details, a
// packing list's cartons and weights). They are never scored as missed.
// What a value given for one of them means depends on why it is set aside:
// - a bank detail is never a field (CLAUDE.md section 5), so a value given for
//   it stays an invented one, and fails the gate when it is at 0.9 or more;
// - a carton or a weight is not read yet, so a value given for it is listed as
//   read but not scored: neither missed, nor invented, nor hidden.

export interface TypedScore {
  readonly score: DocumentScore;
  /** The ids of the truth that were set aside, so the report can say how many. */
  readonly notRead: readonly string[];
  /** The ids a reader gave a value for among the keys not read yet. */
  readonly readNotScored: readonly string[];
}

const keyOf = (id: string): string => id.replace(/\[\d+\]$/, "");

export class TypedFieldsScorer {
  private readonly scorer: AccuracyScorer;

  constructor(private readonly profile: FieldProfile) {
    this.scorer = new AccuracyScorer(profile);
  }

  /**
   * Scores one document. A truth id that is neither a key of the type nor one
   * of its own not-read keys is a fault of the truth, so it throws.
   */
  score(
    truth: readonly TruthEntry[],
    given: readonly GivenField[],
  ): TypedScore {
    const isSetAside = (id: string): boolean =>
      this.profile.notRead.has(keyOf(id));
    const notRead = truth.filter((t) => isSetAside(t.id)).map((t) => t.id);
    const readNotScored = given
      .filter(
        (g) =>
          this.profile.notRead.get(keyOf(g.id)) === "not-read-yet" &&
          g.value !== null &&
          g.value !== "",
      )
      .map((g) => g.id);
    const unscored = new Set(readNotScored);
    return {
      score: this.scorer.scoreDocument(
        truth.filter((t) => !isSetAside(t.id)),
        given.filter((g) => !unscored.has(g.id)),
      ),
      notRead,
      readNotScored,
    };
  }
}
