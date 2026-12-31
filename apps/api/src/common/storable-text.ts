/**
 * Text that a file or a model gave us, as PostgreSQL can store it. It stores no
 * NUL character, so one becomes the sign for a character that cannot be read, and
 * a person sees that a letter is missing. One unit for one: whatever cites the
 * text goes by its place in it. In a request it is refused instead (`parseInput`).
 */
export const storableText = (text: string): string =>
  text.replaceAll("\0", "\ufffd");
