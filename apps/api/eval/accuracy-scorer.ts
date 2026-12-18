import {
  PO_DOCUMENT_FIELD_KINDS,
  PO_DOCUMENT_REQUIRED_KEYS,
  compareDecimal,
  type DocumentValueKind,
  type PoDocumentFieldKey,
} from "@orderpilot/shared";

// The one scorer of the accuracy harness (ADR 0093, step 8 of plan #486). A
// vitest test, the promptfoo provider and the manual run against a running app
// all call it, so there is one definition of "right". It is pure: no files, no
// network, no clock.
//
// What it scores is the stored value of a field, the normalised form the app
// keeps, against the value the ground truth holds. It compares by field id.
// Lines are compared by position (line 0 with line 0), so a reader that
// returns the lines in another order scores every line wrong, and the report
// says so. Confidence is never part of the accuracy: a person reads it beside
// the figure, and it cannot make up for a wrong value.

/** A field of the ground truth: the id ("poNumber", "lines.unitPrice[0]") and its value. */
export interface TruthEntry {
  readonly id: string;
  readonly value: string;
}

/** A field as an extraction gave it. */
export interface GivenField {
  readonly id: string;
  readonly value: string | null;
  readonly confidence: number;
}

/** From this confidence on, a wrong value counts as a confident one: the fault that must never happen. */
export const CONFIDENT_FROM = 0.9;

/**
 * Part number, quantity, unit price and currency: the four values that must
 * match exactly across every document (capability D). The headline gate also
 * demands 100% of them.
 */
export const MATCH_CRITICAL_KEYS: readonly PoDocumentFieldKey[] = [
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
  "currency",
];

export type FieldVerdict = "correct" | "missed" | "wrong";

export interface FieldScore {
  readonly id: string;
  readonly key: PoDocumentFieldKey;
  readonly kind: DocumentValueKind;
  readonly lineIndex: number | null;
  readonly verdict: FieldVerdict;
  readonly required: boolean;
  readonly critical: boolean;
  /** A non-null value that is not the truth, given at 0.9 or more. */
  readonly wrongAtNinety: boolean;
}

/** A value for a field that the truth does not hold. */
export interface InventedField {
  readonly id: string;
  readonly confident: boolean;
}

export interface LineScore {
  readonly index: number;
  /** Part number, quantity and unit price right, and the header currency right. */
  readonly correct: boolean;
}

export interface DocumentScore {
  readonly fields: readonly FieldScore[];
  readonly invented: readonly InventedField[];
  readonly lines: readonly LineScore[];
  /** The lines the extraction gave a value for, against the lines of the truth. */
  readonly givenLineCount: number;
  readonly truthLineCount: number;
  /** Every truth field right, every line right, nothing confidently invented. */
  readonly documentCorrect: boolean;
}

const KEY_PATTERN = /^(.*?)(?:\[(\d+)\])?$/;
const KNOWN_KEYS = new Set<string>(Object.keys(PO_DOCUMENT_FIELD_KINDS));
const REQUIRED = new Set<string>(PO_DOCUMENT_REQUIRED_KEYS);
const CRITICAL = new Set<string>(MATCH_CRITICAL_KEYS);

interface ParsedId {
  readonly key: PoDocumentFieldKey;
  readonly lineIndex: number | null;
}

/** Splits "lines.unitPrice[2]" into its key and line. A name that is no field of a PO gives null. */
export function parseFieldId(id: string): ParsedId | null {
  const match = KEY_PATTERN.exec(id);
  const key = match?.[1];
  if (key === undefined || !KNOWN_KEYS.has(key)) return null;
  const line = match?.[2];
  return {
    key: key as PoDocumentFieldKey,
    lineIndex: line === undefined ? null : Number(line),
  };
}

/**
 * Whether a given value is the truth's. Money and quantity are compared as
 * exact decimals, never as a tolerance: "64.3" is "64.30", and "64.31" is not.
 * A value that does not parse as a decimal is not equal and never throws.
 * Everything else is an exact string match.
 */
export function sameValue(
  kind: DocumentValueKind,
  given: string,
  truth: string,
): boolean {
  if (kind === "money" || kind === "quantity") {
    try {
      return compareDecimal(given, truth) === 0;
    } catch {
      return given === truth;
    }
  }
  return given === truth;
}

const present = (value: string | null): value is string =>
  value !== null && value !== "";

export class AccuracyScorer {
  /** Scores one document. A truth id that is no PO field is a fault of the truth, so it throws. */
  scoreDocument(
    truth: readonly TruthEntry[],
    given: readonly GivenField[],
  ): DocumentScore {
    const byId = new Map(given.map((f) => [f.id, f]));
    const truthIds = new Set(truth.map((t) => t.id));

    const fields = truth.map((entry): FieldScore => {
      const parsed = parseFieldId(entry.id);
      if (parsed === null) {
        throw new RangeError(
          `The truth has a field this scorer does not know: ${entry.id}`,
        );
      }
      const field = byId.get(entry.id);
      const kind = PO_DOCUMENT_FIELD_KINDS[parsed.key];
      const value = field?.value ?? null;
      // An empty string is a missed field, never equal to anything.
      const verdict: FieldVerdict = !present(value)
        ? "missed"
        : sameValue(kind, value, entry.value)
          ? "correct"
          : "wrong";
      return {
        id: entry.id,
        key: parsed.key,
        kind,
        lineIndex: parsed.lineIndex,
        verdict,
        required: REQUIRED.has(parsed.key),
        critical: CRITICAL.has(parsed.key),
        wrongAtNinety:
          verdict === "wrong" && (field?.confidence ?? 0) >= CONFIDENT_FROM,
      };
    });

    // A value on a key the truth lacks. judge() in rule-pages.ts counts it
    // inside wrongAtNinety; here it is its own count, and the gate fails on
    // either, so the two agree on what must never happen.
    const invented = given
      .filter((f) => present(f.value) && !truthIds.has(f.id))
      .map((f) => ({ id: f.id, confident: f.confidence >= CONFIDENT_FROM }));

    const currencyRight = fields.some(
      (f) => f.key === "currency" && f.verdict === "correct",
    );
    const truthLines = new Set(
      fields.flatMap((f) => (f.lineIndex === null ? [] : [f.lineIndex])),
    );
    const lines = [...truthLines]
      .sort((a, b) => a - b)
      .map((index): LineScore => {
        const mine = fields.filter((f) => f.lineIndex === index);
        const right = (key: PoDocumentFieldKey): boolean =>
          mine.some((f) => f.key === key && f.verdict === "correct");
        return {
          index,
          correct:
            currencyRight &&
            right("lines.partNumber") &&
            right("lines.quantity") &&
            right("lines.unitPrice"),
        };
      });
    const givenLines = new Set(
      given.flatMap((f) => {
        const line = parseFieldId(f.id)?.lineIndex ?? null;
        return line !== null && present(f.value) ? [line] : [];
      }),
    );

    return {
      fields,
      invented,
      lines,
      givenLineCount: givenLines.size,
      truthLineCount: truthLines.size,
      documentCorrect:
        fields.every((f) => f.verdict === "correct") &&
        lines.every((l) => l.correct) &&
        givenLines.size === truthLines.size &&
        invented.every((i) => !i.confident),
    };
  }
}
