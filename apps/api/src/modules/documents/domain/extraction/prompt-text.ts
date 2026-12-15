/**
 * The characters a person cannot see, or that look like something else. It is
 * the set `file-name.ts` drops from a name (ADR 0075, decision 2): control and
 * format characters, the line and paragraph separators, every default-ignorable
 * code point, and the blank Braille pattern U+2800 (a symbol that draws as a
 * space, and is not default-ignorable).
 */
const UNSEEN =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;

const OPENING = /\p{Ps}/gu;
const CLOSING = /\p{Pe}/gu;
const WHITE_SPACE_RUN = /\p{White_Space}+/gu;
const WHITE_SPACE_EACH = /\p{White_Space}/gu;
const SPACE_RUN = / {2,}/g;

/** `unit` of the replacement for a match, one UTF-16 unit for one, so offsets stay true. */
const sameLength = (match: string, first: string): string =>
  first + " ".repeat(match.length - first.length);

/**
 * A piece of the document as the model is shown it, with the same length. Every
 * opening bracket of any script becomes "(", every closing one ")", and every
 * unseen unit (a line break, a tab, a zero-width character, a tag character)
 * becomes a space. So a piece of text can never start a line, and can never
 * contain the "[sID@X]" that opens a piece. The box of a match is computed on
 * the original text, and one for one is what keeps its offsets true.
 */
export function promptTextOf(text: string): string {
  return text
    .replace(OPENING, (match) => sameLength(match, "("))
    .replace(CLOSING, (match) => sameLength(match, ")"))
    .replace(UNSEEN, (match) => " ".repeat(match.length));
}

/** The text without its unseen code points: the form a scan reads. */
export function withoutUnseen(text: string): string {
  return text.replace(UNSEEN, "");
}

/**
 * Text as a person reads it, for everything the server prints, stores or
 * quotes: white space runs become one space (JS `\s` misses U+0085, this does
 * not), invisible and bidirectional characters go, and the ends are trimmed.
 */
export function plainText(text: string): string {
  return withoutUnseen(text.replace(WHITE_SPACE_RUN, " "))
    .replace(SPACE_RUN, " ")
    .trim();
}

/**
 * Each white space character as a plain space, one for one, and the ends
 * trimmed. It is the white space rule of `plainText` and no more: it keeps
 * every run and drops no invisible character, for the readers of values, which
 * must tell "1 234" from "1  234" and must not hide what is inside a number.
 */
export function spacedText(text: string): string {
  return text.replace(WHITE_SPACE_EACH, " ").trim();
}
