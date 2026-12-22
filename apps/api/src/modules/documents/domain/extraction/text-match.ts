import { promptTextOf } from "./prompt-text.js";

/** A close match is tried only for quotes of this many squashed characters, and against a text of at most this many. */
export const CLOSE_MIN = 10;
export const CLOSE_MAX_QUOTE = 200;
export const CLOSE_MAX_TEXT = 2_000;
/** A close match needs `1 - edits / length` of at least this. */
export const CLOSE_SIMILARITY = 0.9;

const WHITE_SPACE = /\p{White_Space}/u;
const WORD_CHARACTER = /^[\p{L}\p{M}\p{N}]$/u;
const KEPT_IN_SQUASH = /^[\p{L}\p{N}]$/u;
/** One of these between two word characters keeps them in one word: PO-LK-4926, 7,149.60, 30/10/2026, 1.0. */
const CONNECTORS = "-_/.,'&";

/** A start and an end in the original text, end excluded. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** What is left of a search, shared by every close match of one document. */
export interface WorkBudget {
  left: number;
}

/** Takes `cost` from the budget. When it cannot pay, the budget is emptied and the answer is false. */
function pay(budget: WorkBudget | undefined, cost: number): boolean {
  if (budget === undefined) return true;
  if (budget.left < cost) {
    budget.left = 0;
    return false;
  }
  budget.left -= cost;
  return true;
}

/**
 * A text prepared for matching. Every array is indexed by a UTF-16 unit of the
 * text it describes, so a match can be walked back to the original.
 */
export interface MatchText {
  /** `promptTextOf` of the original, white space runs made one space, the ends trimmed. */
  readonly text: string;
  /** For each unit of `text`, its index in the original. */
  readonly source: readonly number[];
  /** For each unit of `text`, the word it belongs to, or null. */
  readonly wordId: readonly (number | null)[];
  /** `text` folded: NFKC, lower case, only letters and digits. */
  readonly squash: string;
  /** For each unit of `squash`, its index in `text`. One character can give several units. */
  readonly squashSource: readonly number[];
}

interface Collapsed {
  readonly text: string;
  readonly source: number[];
}

function collapsed(original: string): Collapsed {
  const prompt = promptTextOf(original);
  const source: number[] = [];
  let text = "";
  let pending: number | null = null;
  for (let at = 0; at < prompt.length; at++) {
    const unit = prompt.charAt(at);
    if (WHITE_SPACE.test(unit)) {
      if (text !== "" && pending === null) pending = at;
      continue;
    }
    if (pending !== null) {
      text += " ";
      source.push(pending);
      pending = null;
    }
    text += unit;
    source.push(at);
  }
  return { text, source };
}

function wordIdsOf(text: string): (number | null)[] {
  const ids: (number | null)[] = Array.from(
    { length: text.length },
    () => null,
  );
  const points: { at: number; length: number; word: boolean }[] = [];
  let at = 0;
  for (const point of text) {
    points.push({ at, length: point.length, word: WORD_CHARACTER.test(point) });
    at += point.length;
  }
  const mark = (index: number, id: number): void => {
    const p = points[index];
    if (p === undefined) return;
    for (let k = 0; k < p.length; k++) ids[p.at + k] = id;
  };
  const idOf = (index: number): number | null => {
    const p = points[index];
    return p === undefined ? null : (ids[p.at] ?? null);
  };
  const isConnector = (index: number): boolean => {
    const c = points[index];
    return c !== undefined && CONNECTORS.includes(text.charAt(c.at));
  };
  // "No.PO-MV-4569" is a label printed against its value with no space (the
  // text layer has no gap to show). A full stop between two letters is the end
  // of a label there, so the value may be quoted alone. Only a capital after
  // the stop counts, so "john.smith" and "www.site.com" stay one word, and
  // "7,149.60", "1.0" and "30.10.2026" keep their stop because a digit is beside it.
  const isLetterDots = (a: number, dot: number, b: number): boolean => {
    const c = (i: number): string => text.charAt(points[i]?.at ?? 0);
    return c(dot) === "." && !/\p{N}/u.test(c(a)) && /\p{Lu}/u.test(c(b));
  };
  let next = 0;
  for (let j = 0; j < points.length; j++) {
    const p = points[j];
    if (p?.word !== true) continue;
    const before = points[j - 1];
    const joinedTo = points[j - 2];
    if (before?.word === true) {
      mark(j, idOf(j - 1) ?? next++);
    } else if (
      joinedTo?.word === true &&
      isConnector(j - 1) &&
      !isLetterDots(j - 2, j - 1, j)
    ) {
      const id = idOf(j - 2) ?? next++;
      mark(j - 1, id);
      mark(j, id);
    } else {
      mark(j, next++);
    }
  }
  return ids;
}

function squashOf(text: string): {
  squash: string;
  squashSource: number[];
} {
  let squash = "";
  const squashSource: number[] = [];
  let at = 0;
  for (const point of text) {
    // A character can fold to several (U+0130 gives a letter and a mark), and
    // a unit is tied to the unit of the character it came from, so that the
    // end of a match never lands inside a surrogate pair.
    let unit = 0;
    for (const folded of point.normalize("NFKC").toLowerCase()) {
      if (KEPT_IN_SQUASH.test(folded)) {
        for (let k = 0; k < folded.length; k++) {
          squash += folded.charAt(k);
          squashSource.push(at + Math.min(unit + k, point.length - 1));
        }
      }
      unit += folded.length;
    }
    at += point.length;
  }
  return { squash, squashSource };
}

/** The words of a text, as a match sees them: PO-LK-4926 and 7,149.60 are one word each. */
export function wordsOf(text: string): string[] {
  const ids = wordIdsOf(text);
  const words: string[] = [];
  let current = "";
  let currentId: number | null = null;
  for (let at = 0; at < text.length; at++) {
    const id = ids[at] ?? null;
    if (id !== null && id === currentId) {
      current += text.charAt(at);
      continue;
    }
    if (current !== "") words.push(current);
    current = id === null ? "" : text.charAt(at);
    currentId = id;
  }
  if (current !== "") words.push(current);
  return words;
}

export function matchTextOf(original: string): MatchText {
  const { text, source } = collapsed(original);
  return { text, source, wordId: wordIdsOf(text), ...squashOf(text) };
}

/**
 * A quote prepared once. The searches take it, so that a quote looked for in
 * thousands of segments is folded once and not once for each of them.
 */
export interface Quote {
  /** The quote as `MatchText.text` writes a text. */
  readonly text: string;
  /** The quote as `MatchText.squash` writes a text. */
  readonly squash: string;
}

export function quoteOf(original: string): Quote {
  const { text } = collapsed(original);
  return { text, squash: squashOf(text).squash };
}

/** True when a span of `text` starts or ends inside a word. */
function cutsAWord(hay: MatchText, start: number, end: number): boolean {
  const { wordId } = hay;
  const before = wordId[start - 1];
  const first = wordId[start];
  const last = wordId[end - 1];
  const after = wordId[end];
  const startCuts =
    start > 0 && before !== null && before !== undefined && before === first;
  const endCuts =
    end < wordId.length &&
    last !== null &&
    last !== undefined &&
    last === after;
  return startCuts || endCuts;
}

/** The span in the original text that covers the units [start, end) of `hay.text`. */
function originalSpan(hay: MatchText, start: number, end: number): Span | null {
  const from = hay.source[start];
  const to = hay.source[end - 1];
  return from === undefined || to === undefined
    ? null
    : { start: from, end: to + 1 };
}

/**
 * The first span of `text` that holds `quote` as `text` writes it and cuts no
 * word. Each hit that cuts a word takes the length of the quote from the
 * budget, if one is given: on a repetitive text there is a hit at almost every
 * unit, and each one compares the whole quote. With too little left, nothing
 * more is found, but a hit that does not cut a word is still returned.
 */
export function findExact(
  hay: MatchText,
  quote: Quote,
  budget?: WorkBudget,
): Span | null {
  const needle = quote.text;
  if (needle === "") return null;
  for (
    let at = hay.text.indexOf(needle);
    at >= 0;
    at = hay.text.indexOf(needle, at + 1)
  ) {
    if (!cutsAWord(hay, at, at + needle.length)) {
      return originalSpan(hay, at, at + needle.length);
    }
    if (!pay(budget, needle.length)) return null;
  }
  return null;
}

/**
 * The first span of `text` that holds the quote once case, spacing and
 * punctuation are folded away. A quote with nothing left after folding ("$",
 * "---") matches nothing: an empty needle would match anywhere. Each hit
 * that cuts a word is paid for from the budget, as in `findExact`.
 */
export function findSquashed(
  hay: MatchText,
  quote: Quote,
  budget?: WorkBudget,
): Span | null {
  const needle = quote.squash;
  if (needle === "") return null;
  for (
    let at = hay.squash.indexOf(needle);
    at >= 0;
    at = hay.squash.indexOf(needle, at + 1)
  ) {
    const span = textSpanOfSquash(hay, at, at + needle.length);
    if (span !== null && !cutsAWord(hay, span.start, span.end)) {
      return originalSpan(hay, span.start, span.end);
    }
    if (!pay(budget, needle.length)) return null;
  }
  return null;
}

/**
 * How many places hold the quote once folded, whole words only. It stops at
 * `limit`. A budget that cannot pay for the next hit answers `limit`: a count
 * that cannot be finished must not look like a unique place.
 */
export function countSquashed(
  hay: MatchText,
  quote: Quote,
  limit: number,
  budget?: WorkBudget,
): number {
  const needle = quote.squash;
  if (needle === "") return 0;
  let found = 0;
  for (
    let at = hay.squash.indexOf(needle);
    at >= 0 && found < limit;
    at = hay.squash.indexOf(needle, at + 1)
  ) {
    if (!pay(budget, needle.length)) return limit;
    const span = textSpanOfSquash(hay, at, at + needle.length);
    if (span !== null && !cutsAWord(hay, span.start, span.end)) found += 1;
  }
  return found;
}

/** The units of `text` from the first to the last of the squash units [start, end). */
function textSpanOfSquash(
  hay: MatchText,
  start: number,
  end: number,
): Span | null {
  const first = hay.squashSource[start];
  const last = hay.squashSource[end - 1];
  return first === undefined || last === undefined
    ? null
    : { start: first, end: last + 1 };
}

/**
 * The best place for `quote` in `hay` with a few edits: a semi-global edit
 * distance of the folded quote against the folded text. A match needs a
 * similarity of CLOSE_SIMILARITY or more. It costs quote length times text
 * length from the budget, and with too little left it empties the budget and
 * answers null, so a document that spends its work fails closed. The best
 * match wins, the earliest on a tie, widened to whole words.
 */
export function findClose(
  hay: MatchText,
  quote: Quote,
  budget: WorkBudget,
): Span | null {
  const needle = quote.squash;
  const m = needle.length;
  const n = hay.squash.length;
  if (m < CLOSE_MIN || m > CLOSE_MAX_QUOTE || n > CLOSE_MAX_TEXT || n === 0) {
    return null;
  }
  if (!pay(budget, m * n)) return null;

  // Two rows of edits and two of starts, swapped after each unit of the text:
  // up to 400,000 steps a segment must not make four objects each.
  let prevEdits = Int32Array.from({ length: m + 1 }, (_, i) => i);
  let prevStart = new Int32Array(m + 1);
  let nextEdits = new Int32Array(m + 1);
  let nextStart = new Int32Array(m + 1);
  let best: { edits: number; start: number; end: number } | null = null;
  for (let j = 1; j <= n; j++) {
    const unit = hay.squash.charCodeAt(j - 1);
    nextEdits[0] = 0;
    nextStart[0] = j;
    for (let i = 1; i <= m; i++) {
      // On a tie the diagonal wins, then the step along the text, then the
      // step along the quote: the same choice at every cell.
      let edits =
        (prevEdits[i - 1] ?? 0) + (needle.charCodeAt(i - 1) === unit ? 0 : 1);
      let start = prevStart[i - 1] ?? 0;
      const up = (nextEdits[i - 1] ?? 0) + 1;
      if (up < edits) {
        edits = up;
        start = nextStart[i - 1] ?? 0;
      }
      const left = (prevEdits[i] ?? 0) + 1;
      if (left < edits) {
        edits = left;
        start = prevStart[i] ?? 0;
      }
      nextEdits[i] = edits;
      nextStart[i] = start;
    }
    const last = nextEdits[m] ?? m;
    if (best === null || last < best.edits) {
      best = { edits: last, start: nextStart[m] ?? 0, end: j };
    }
    [prevEdits, nextEdits] = [nextEdits, prevEdits];
    [prevStart, nextStart] = [nextStart, prevStart];
  }
  if (best === null || (m - best.edits) / m < CLOSE_SIMILARITY) return null;
  const inText = textSpanOfSquash(hay, best.start, best.end);
  if (inText === null) return null;
  const widened = wholeWords(hay, inText);
  return originalSpan(hay, widened.start, widened.end);
}

function wholeWords(hay: MatchText, span: Span): Span {
  let { start, end } = span;
  const same = (a: number, b: number): boolean => {
    const x = hay.wordId[a];
    return x !== null && x !== undefined && x === hay.wordId[b];
  };
  while (start > 0 && same(start - 1, start)) start -= 1;
  while (end < hay.text.length && same(end - 1, end)) end += 1;
  return { start, end };
}
