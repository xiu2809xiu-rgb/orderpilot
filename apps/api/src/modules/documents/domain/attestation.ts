/**
 * True only when the header says exactly "true" (any case). Anything else, a
 * missing header included, is no statement: a typo must not count as one, and
 * a person who did not state it is never recorded as having stated it.
 */
export function attestedFrom(header: string | undefined): boolean {
  return header?.trim().toLowerCase() === "true";
}
