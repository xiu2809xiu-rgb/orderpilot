import {
  CLASSIFIED_DOCUMENT_TYPES,
  CONFIDENCE_HIGH,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import type { TypeSet } from "./type-catalogue.js";

// The scorer of the document-type figure (ADR 0097), beside the field scorer
// and as pure as it is: no files, no network, no clock. It counts, and every
// figure it gives is a whole number or a ratio of two of them.

/** A document that was read: the true type, the type given, and how sure. */
export interface ScoredTypeCase {
  readonly id: string;
  readonly set: TypeSet;
  readonly expected: ClassifiedDocumentType;
  readonly given: ClassifiedDocumentType;
  readonly confidence: number;
}

export interface TypeRow {
  readonly type: ClassifiedDocumentType;
  /** Documents of this true type. */
  readonly expected: number;
  /** Documents given this type. */
  readonly predicted: number;
  /** Documents of this true type that were given it. */
  readonly right: number;
  /** right / expected, or null when no document has this type. */
  readonly recall: number | null;
  /** right / predicted, or null when nothing was given this type. */
  readonly precision: number | null;
}

export interface ConfusionPair {
  readonly expected: ClassifiedDocumentType;
  readonly given: ClassifiedDocumentType;
  readonly count: number;
}

export interface TypeFigures {
  readonly total: number;
  readonly right: number;
  /** right / total, or 0 when there is nothing to count. */
  readonly accuracy: number;
  readonly byType: readonly TypeRow[];
  readonly bySet: readonly {
    readonly set: TypeSet;
    readonly total: number;
    readonly right: number;
  }[];
  readonly confusion: readonly ConfusionPair[];
  /** Right type, confidence under 0.9: a person would confirm it. Reported, not gated. */
  readonly rightBelowNinety: readonly string[];
  /** Wrong type at 0.9 or more: the fault that must never happen. Gated. */
  readonly wrongAtNinety: readonly string[];
}

const ratio = (part: number, whole: number): number | null =>
  whole === 0 ? null : part / whole;

export class TypeScorer {
  score(cases: readonly ScoredTypeCase[]): TypeFigures {
    const isRight = (c: ScoredTypeCase): boolean => c.expected === c.given;
    const right = cases.filter(isRight).length;

    const byType = CLASSIFIED_DOCUMENT_TYPES.map((type): TypeRow => {
      const expected = cases.filter((c) => c.expected === type).length;
      const predicted = cases.filter((c) => c.given === type).length;
      const hit = cases.filter((c) => c.expected === type && isRight(c)).length;
      return {
        type,
        expected,
        predicted,
        right: hit,
        recall: ratio(hit, expected),
        precision: ratio(hit, predicted),
      };
    });

    const bySet = (["demo", "holdout", "fixture"] as const).map((set) => {
      const inSet = cases.filter((c) => c.set === set);
      return {
        set,
        total: inSet.length,
        right: inSet.filter(isRight).length,
      };
    });

    // Written in the order of the types, so the same run gives the same lines.
    const confusion: ConfusionPair[] = [];
    for (const expected of CLASSIFIED_DOCUMENT_TYPES) {
      for (const given of CLASSIFIED_DOCUMENT_TYPES) {
        if (expected === given) continue;
        const count = cases.filter(
          (c) => c.expected === expected && c.given === given,
        ).length;
        if (count > 0) confusion.push({ expected, given, count });
      }
    }

    // CONFIDENCE_HIGH is the one cut-off of the app: 0.9 is confident.
    const confident = (c: ScoredTypeCase): boolean =>
      c.confidence >= CONFIDENCE_HIGH;
    return {
      total: cases.length,
      right,
      accuracy: cases.length === 0 ? 0 : right / cases.length,
      byType,
      bySet,
      confusion,
      rightBelowNinety: cases
        .filter((c) => isRight(c) && !confident(c))
        .map((c) => c.id),
      wrongAtNinety: cases
        .filter((c) => !isRight(c) && confident(c))
        .map((c) => c.id),
    };
  }
}
