/**
 * Marks that nobody sees, such as a zero-width space. The prompt guard takes
 * them out of what a model reads, so a line that kept one could not be copied.
 */
const UNSEEN = /\p{Cf}/gu;
const WHITESPACE_OR_CONTROL = /[\s\p{Cc}]+/gu;

/** A text of the customer's PO as one line: it can hold a line break or a control character. */
export function oneLine(text: string): string {
  return text.replace(UNSEEN, "").replace(WHITESPACE_OR_CONTROL, " ").trim();
}

const REFERENCE_MAX_LENGTH = 60;

/**
 * The customer's own number for the PO, folded to one line and cut: the
 * subject is one line of at most 150 characters (a database CHECK), and the
 * longest words around the number are 25 characters, so a starter can never
 * break the constraint.
 */
export function tidyReference(poRef: string): string {
  return oneLine(poRef).slice(0, REFERENCE_MAX_LENGTH).trim();
}

export const SIGN_OFF = "Kind regards,\nSpectra Innovations";
