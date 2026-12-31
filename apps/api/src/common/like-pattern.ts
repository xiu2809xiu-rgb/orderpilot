/** `%`, `_` and the backslash itself: what LIKE reads as something else than the character. */
const LIKE_MARKS = /[\\%_]/g;

/**
 * What a person typed, for a LIKE that has to find it letter by letter. Prisma's
 * `contains` and its `equals` without regard to capitals both become a LIKE and
 * escape nothing, so "100%" would find every row that has "100" in it.
 */
export function likeLiteral(typed: string): string {
  return typed.replace(LIKE_MARKS, "\\$&");
}
