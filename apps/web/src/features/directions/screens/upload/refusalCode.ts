import {
  DOCUMENT_REVIEW_REFUSALS,
  type DocumentReviewRefusal,
} from "@orderpilot/shared";
import { ApiError } from "@/lib/api/errors";

/** What was decided on when it was refused: a field by its id, a line by its number, or the whole document. */
export interface Refusal {
  readonly scope: "field" | "line" | "document";
  readonly key: string;
  /** The code the server gave, or null for a fault with no code (the network, a 5xx, a 403). */
  readonly code: DocumentReviewRefusal | null;
  /** The field ids a `fields_left` refusal names. */
  readonly paths: readonly string[];
  readonly error: unknown;
}

const isCode = (word: string): word is DocumentReviewRefusal =>
  (DOCUMENT_REVIEW_REFUSALS as readonly string[]).includes(word);

/**
 * The code of a refused decision. The server puts it in `details[].message`
 * and the page words it itself, so the English of `message` is never shown.
 */
export function refusalOf(
  scope: Refusal["scope"],
  key: string,
  error: unknown,
): Refusal {
  const details = error instanceof ApiError ? error.details : [];
  const coded = details.find((detail) => isCode(detail.message));
  const code = coded && isCode(coded.message) ? coded.message : null;
  return {
    scope,
    key,
    code,
    paths: details
      .filter((detail) => detail.message === "fields_left")
      .map((detail) => detail.path),
    error,
  };
}

/** A 409 means what the person saw is not what the server holds: ask again. */
export const isConflict = (error: unknown) =>
  error instanceof ApiError && error.status === 409;
