import {
  DOCUMENT_BLOCKING_WARNINGS,
  type DocumentExtractionWarning,
} from "@orderpilot/shared";
import { FieldReview, type ReviewField } from "./field-review.js";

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

/**
 * Whether a document may be confirmed, and which fields it then confirms as
 * read. The person must have decided every field that needs a person: the ones
 * the reader was unsure of, every required one, every one read from hidden or
 * instruction-like text and every one with no value. The fields that read
 * clearly and are optional are confirmed as read, in the same transaction, so
 * that a person is not asked to click through eighteen clear fields.
 *
 * A dropped line is out of all of this. A document that says it is not a PO,
 * or holds two currencies, is never confirmed whatever was decided.
 */
export class DocumentConfirmation {
  constructor(private readonly review = new FieldReview()) {}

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
