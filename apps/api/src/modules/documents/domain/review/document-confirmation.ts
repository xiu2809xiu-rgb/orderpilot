import {
  DOCUMENT_BLOCKING_WARNINGS,
  DOCUMENT_KEYS_A_PERSON_DECIDES,
  type DocumentFieldKey,
  type ClassifiedDocumentType,
  type DocumentExtractionWarning,
} from "@orderpilot/shared";
import { FieldReview, type ReviewField } from "./field-review.js";

/**
 * Money a document asks for is never confirmed as read: a clear reading of an
 * amount due can add up and still be the wrong figure (ADR 0096). The web's
 * copy of this rule reads the same list.
 */
const ALWAYS_DECIDED: ReadonlySet<DocumentFieldKey> = new Set(
  DOCUMENT_KEYS_A_PERSON_DECIDES,
);

/** The path of the one detail that says no line is kept: a fixed word, never data. */
export const NO_LINE_KEPT = "lines";

export type ConfirmationCheck =
  | {
      readonly ok: true;
      /** Ids of the fields that read clearly and were never decided: confirmed as read. */
      readonly asRead: readonly string[];
    }
  | { readonly ok: false; readonly code: "warning_blocks_confirm" }
  | {
      readonly ok: false;
      readonly code: "fields_left";
      /** Field ids, and the word `lines` when every line was dropped. Never a value. */
      readonly ids: readonly string[];
    };

/** What the type of a document says about confirming it (A-1, ADR 0095). */
export type TypeCheck =
  | {
      readonly ok: true;
      /** False for a decided type other than a customer PO: no field rule applies. */
      readonly checksFields: boolean;
    }
  | { readonly ok: false; readonly code: "type_left" };

/**
 * Whether a document may be confirmed, and which fields it then confirms as
 * read. The person must have decided every field that needs a person: the ones
 * the reader was unsure of, every required one, every one read from hidden or
 * instruction-like text and every one with no value. The fields that read
 * clearly and are optional are confirmed as read, in the same transaction, so
 * that a person is not asked to click through eighteen clear fields.
 *
 * A dropped line is out of all of this. A document that says it is not a PO,
 * or holds two currencies, is never confirmed whatever was decided: a person's
 * Customer PO decision does not lift that (ADR 0084 stands, ADR 0095).
 *
 * A document with a type needs the type decided first. A decided type other
 * than a customer PO has no fields to decide, so it is confirmed as it is.
 */
export class DocumentConfirmation {
  constructor(private readonly review = new FieldReview()) {}

  /**
   * What the type allows. No type row (read before A-1) keeps today's rules,
   * and an undecided type is left for the person.
   */
  typeCheck(
    classification: {
      readonly decidedType: ClassifiedDocumentType | null;
    } | null,
  ): TypeCheck {
    if (classification === null) return { ok: true, checksFields: true };
    if (classification.decidedType === null) {
      return { ok: false, code: "type_left" };
    }
    return {
      ok: true,
      checksFields: classification.decidedType === "CUSTOMER_PO",
    };
  }

  check(
    fields: readonly ReviewField[],
    droppedLines: readonly number[],
    warnings: readonly DocumentExtractionWarning[],
  ): ConfirmationCheck {
    if (
      warnings.some((w) =>
        (DOCUMENT_BLOCKING_WARNINGS as readonly string[]).includes(w),
      )
    ) {
      return { ok: false, code: "warning_blocks_confirm" };
    }
    const dropped = new Set(droppedLines);
    const inKept = fields.filter(
      (field) => field.lineIndex === null || !dropped.has(field.lineIndex),
    );
    const pending = inKept.filter((field) => field.reviewStatus === "PENDING");
    const needsPerson = (field: ReviewField): boolean =>
      field.uncertain ||
      field.required ||
      ALWAYS_DECIDED.has(field.key) ||
      this.review.mustBeTyped(field) ||
      field.value === null ||
      field.value === "";

    const left = pending.filter(needsPerson).map((field) => field.id);
    const hasKeptLine = inKept.some((field) => field.lineIndex !== null);
    if (!hasKeptLine) left.push(NO_LINE_KEPT);
    if (left.length > 0) return { ok: false, code: "fields_left", ids: left };
    return {
      ok: true,
      asRead: pending
        .filter((field) => !needsPerson(field))
        .map((field) => field.id),
    };
  }
}
