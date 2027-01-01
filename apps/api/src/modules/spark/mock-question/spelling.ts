// How people write in a hurry, as the offline mock reads it: "cant", "u", "hv",
// and the words of this trade with two letters swapped. A name is left as it was
// typed, because the search finds one that comes close by itself.

const SHORT: ReadonlyMap<string, string> = new Map([
  ["u", "you"],
  ["ur", "your"],
  ["n", "and"],
  ["+", "and"],
  ["/", "or"],
  ["w", "with"],
  ["hv", "have"],
  ["shld", "should"],
  ["cld", "could"],
  ["wld", "would"],
  ["abt", "about"],
  ["frm", "from"],
  ["thks", "thanks"],
  ["tks", "thanks"],
  ["tmr", "tomorrow"],
  ["whats", "what"],
  ["wheres", "where"],
  ["whos", "who"],
  ["theres", "there"],
  ["thats", "that"],
  ["im", "i'm"],
  ["ive", "i've"],
  ["teh", "the"],
  ["hte", "the"],
  ["adn", "and"],
  ["taht", "that"],
  ["wiht", "with"],
]);

/** "Didnt" and "cant" have lost their mark, and "want" has not. */
const WITHOUT_MARK =
  /^(ca|wo|do|does|did|is|are|was|were|has|have|had|could|would|should)nt$/;

const KNOWN: readonly string[] =
  "invoice invoices document documents packing proforma purchase confirm confirmed checked checking uploaded waybill january february august september october november december".split(
    " ",
  );
const SHORTEST = 6;

/** Whether two letters side by side are swapped, or one is missing or too many: "invocie", "docment", "confirrmed". */
function isSlipOf(word: string, known: string): boolean {
  const isLonger = word.length > known.length;
  const [short, long] = isLonger ? [known, word] : [word, known];
  let at = 0;
  while (at < short.length && short[at] === long[at]) at += 1;
  if (long.length === short.length + 1) {
    return short.slice(at) === long.slice(at + 1);
  }
  return (
    long.length === short.length &&
    short[at] === long[at + 1] &&
    short[at + 1] === long[at] &&
    short.slice(at + 2) === long.slice(at + 2)
  );
}

/** A word in lower case as it is meant. "Invoiced" is a word of its own, and no slip. */
export function meantBy(low: string): string {
  const short = SHORT.get(low);
  if (short !== undefined) return short;
  if (WITHOUT_MARK.test(low)) return `${low.slice(0, -2)}n't`;
  if (low.length < SHORTEST || KNOWN.some((known) => low.startsWith(known))) {
    return low;
  }
  return KNOWN.find((known) => isSlipOf(low, known)) ?? low;
}
