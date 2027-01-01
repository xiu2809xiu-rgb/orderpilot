// How people write in a hurry, as the offline mock reads it: "cant", "u", "hv",
// and the words of this trade with two letters swapped. A name is left as it was
// typed, because the search finds one that comes close by itself. What they write
// around a question is no part of it: a greeting, the "Re:" of a mail, a "lah".

const BEFORE_IT =
  /^(?:(?:hi|hey|hello|dear|good (?:morning|afternoon|evening|day))(?:\s+(?:spark|team|all|there|everyone|both|sir|madam|sir\/madam))*[\s,.!:]+(?=\S)(?!(?:spark|team|all|there|everyone|both|sir|madam)\b)|(?:re|fwd?|subj(?:ect)?|attn|attention)\s*:\s*|(?:please |pls |kindly )?do the needful[\s,.!:]*)+/iu;
/** "Quick question: ...", "Hmm, ...", "Wrong one. ..." and "1) ..." only lead to it, and "No. 4500123" is a number. */
const LEADS_TO_IT =
  /^(?:(?:(?:@spark|fyi|btw|excuse me|pardon me|oh and)\b[\s,.:!-]*|(?:(?:quick|one|last|next|another|one more|one last)\s+)?(?:question|thing|one)\s*[,.:!-]+|(?:h+m+|well|oh|oops|right|alright|nice|cool|perfect|next|again|first|no|yes|so|ok(?:ay)?|(?:ok(?:ay)? )?(?:thanks|great|good|sorry)|by the way|as discussed|(?:as|like) i said|(?:just )?checking|help me|to do|task|morning|afternoon|evening|(?:(?:that|this)(?:['\u2019]?s| is| was) )?(?:the )?wrong one|not (?:that|this) one)\s*[,.:!]+|[-*>\u2022]+|\(?(?:\d{1,2}|[a-h])\))(?:\s+(?![\d#])|\s*$))+/iu;
/** "Would you be able to find ..." and "is it possible to see ..." ask to find and to see, and "are you able to read ..." what Spark can do. */
const POLITELY =
  /^(?:(?:are|can|could|will|would) you (?:be )?(?:able to|(?:so (?:kind|good)|kind enough) (?:(?:as )?to|and))|(?:is|would) it (?:be )?possible to|i(?: would|['\u2019]d) (?:be grateful|appreciate it) if you (?:can|could|would))\s+(?=(?:please )?(?:find|see|show|get|have|send|give|look|search|check|list|pull|share|forward)\b)/iu;
const A_REQUEST = /^(?:request(?:ing)?|requir(?:e|ed|ing))\b[\s:]*(?=\S)/iu;
const THE_SAME =
  /\b(?:the )?same(?: question| thing| search| again)?\s+(?=(?:for|with|from|of)\s)/giu;
const AT_THE_END =
  /,?\s+(?:lah|leh|lor|ah|hor|meh|sia|ya|yah|tq|ty)(?=\s*(?:[.,;:!?]|$))/gu;
const OR_NOT = /\banot\b/giu;

/** A sentence without what people write around it. */
export const withoutFrills = (sentence: string): string =>
  sentence
    .replace(BEFORE_IT, "")
    .replace(LEADS_TO_IT, "")
    .replace(POLITELY, "")
    .replace(A_REQUEST, "need ")
    .replace(THE_SAME, "")
    .replace(AT_THE_END, "")
    .replace(OR_NOT, "or not");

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
  ["re", "about"],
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
