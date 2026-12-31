/** Everyday plurals of this trade that the rules below leave alone. */
const KNOWN_PLURALS: ReadonlyMap<string, string> = new Map([
  ["mice", "mouse"],
  ["pcs", "pc"],
]);

/** A shorter word that ends in "s", such as "GPS" or "UPS", is seldom a plural. */
const SHORTEST_PLURAL = 4;

/**
 * "monitors" is a monitor, "switches" a switch and "batteries" a battery. A word
 * in lower case that is no plural comes back as it is. For a search box: what it
 * gives is looked for beside what was typed, and never in its place.
 */
export function singularOf(word: string): string {
  const known = KNOWN_PLURALS.get(word);
  if (known !== undefined) return known;
  if (word.length < SHORTEST_PLURAL) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(?:ch|sh|s|x|z)es$/.test(word)) return word.slice(0, -2);
  return /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}
