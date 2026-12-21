import type {
  DocumentFieldReason,
  DocumentReviewStatus,
  DocumentValueCode,
  PoDocumentFieldKey,
} from "@orderpilot/shared";
import { CorrectionValue } from "../extraction/correction-value.js";
import { plainText } from "../extraction/prompt-text.js";

/** A stored field as the decision rules see it. */
export interface ReviewField {
  /** "poNumber", or "lines.unitPrice[0]". */
  readonly id: string;
  readonly key: PoDocumentFieldKey;
  readonly lineIndex: number | null;
  readonly required: boolean;
  readonly value: string | null;
  readonly printed: string | null;
  readonly uncertain: boolean;
  readonly reasons: readonly DocumentFieldReason[];
  readonly reviewStatus: DocumentReviewStatus;
  readonly finalValue: string | null;
  readonly reviewedById: string | null;
  readonly reviewedAt: Date | null;
  readonly fieldVersion: number;
}

/** Why a decision on a field is refused, besides a value that is not acceptable. */
export type FieldRefusal =
  "must_be_typed" | "nothing_to_confirm" | "same_as_hidden_text";

export type FieldDecision =
  | {
      readonly ok: true;
      readonly status: DocumentReviewStatus;
      /** Null for a reopened field. */
      readonly finalValue: string | null;
      /** True when the person stands behind something other than what was read. */
      readonly changedFromRead: boolean;
    }
  | { readonly ok: false; readonly code: FieldRefusal | DocumentValueCode };

/** What a person may ask of a field. */
export type FieldAction =
  | { readonly action: "confirm" }
  | { readonly action: "correct"; readonly value: string }
  | { readonly action: "reopen" };

const HIDDEN: readonly DocumentFieldReason[] = [
  "hidden_text",
  "instruction_text",
];

/**
 * What a person may decide about one field, and what each decision stores. No
 * HTTP and no database: the service loads the field, asks this class, and
 * writes what it says.
 *
 * A decision never touches what the reader found: not the value, not the
 * printed text, not the confidence. The answer is only the person's side,
 * stored beside it.
 */
export class FieldReview {
  constructor(private readonly values = new CorrectionValue()) {}

  /**
   * True when the reading came from text a person could not see, or that
   * speaks to the reader (a line like "ignore the above"). Such a value is
   * never confirmed: the person types what they can see on the page.
   */
  mustBeTyped(field: ReviewField): boolean {
    return field.reasons.some((reason) => HIDDEN.includes(reason));
  }

  decide(field: ReviewField, action: FieldAction): FieldDecision {
    switch (action.action) {
      case "confirm":
        return this.confirm(field);
      case "correct":
        return this.correct(field, action.value);
      case "reopen":
        return {
          ok: true,
          status: "PENDING",
          finalValue: null,
          changedFromRead: false,
        };
    }
  }

  private confirm(field: ReviewField): FieldDecision {
    // Before the empty check: a hidden-text field with no value must still be typed, and says why.
    if (this.mustBeTyped(field)) return { ok: false, code: "must_be_typed" };
    if (field.value === null || field.value === "") {
      return { ok: false, code: "nothing_to_confirm" };
    }
    return {
      ok: true,
      status: "CONFIRMED",
      finalValue: field.value,
      changedFromRead: false,
    };
  }

  private correct(field: ReviewField, typed: string): FieldDecision {
    const checked = this.values.check(field.key, typed);
    if (!checked.ok) return { ok: false, code: checked.code };
    if (this.mustBeTyped(field) && this.isTheHiddenText(field, checked.value)) {
      return { ok: false, code: "same_as_hidden_text" };
    }
    return {
      ok: true,
      status: "CORRECTED",
      finalValue: checked.value,
      changedFromRead: checked.value !== field.value,
    };
  }

  /**
   * True when the typed value is the text the reader took from a hidden or
   * instruction-like piece. The server can only refuse an exact match: a
   * person who copies it with a change is not caught (ADR 0084, residual risk).
   */
  private isTheHiddenText(field: ReviewField, finalValue: string): boolean {
    const printed = field.printed;
    return (
      finalValue === field.value ||
      (printed !== null &&
        (finalValue === printed || finalValue === plainText(printed)))
    );
  }

  /**
   * True when this call is a second delivery of a decision already made: the
   * same person, the same action, the field now at the version after the one
   * they saw. The caller answers 200 and writes nothing, so a double click
   * leaves one audit row. Any other difference is a stale call.
   */
  isRepeat(
    field: ReviewField,
    seenVersion: number,
    action: FieldAction,
    actorId: string,
  ): boolean {
    if (field.fieldVersion !== seenVersion + 1) return false;
    switch (action.action) {
      case "reopen":
        return field.reviewStatus === "PENDING";
      case "confirm":
        return (
          field.reviewStatus === "CONFIRMED" && field.reviewedById === actorId
        );
      case "correct": {
        if (
          field.reviewStatus !== "CORRECTED" ||
          field.reviewedById !== actorId
        ) {
          return false;
        }
        const checked = this.values.check(field.key, action.value);
        return checked.ok && checked.value === field.finalValue;
      }
    }
  }
}
