import { describe, expect, it } from "vitest";
import {
  countSquashed as countIn,
  findClose as closeIn,
  findExact as exactIn,
  findSquashed as squashedIn,
  matchTextOf,
  quoteOf,
  type MatchText,
  type Span,
  type WorkBudget,
} from "./text-match.js";

const findExact = (hay: MatchText, quote: string): Span | null =>
  exactIn(hay, quoteOf(quote));
const findSquashed = (hay: MatchText, quote: string): Span | null =>
  squashedIn(hay, quoteOf(quote));
const findClose = (
  hay: MatchText,
  quote: string,
  budget: WorkBudget,
): Span | null => closeIn(hay, quoteOf(quote), budget);

const LINE = "Purchase order no. PO-LK-4926";

const spanIn = (original: string, quote: string): string | null => {
  const found: Span | null = findExact(matchTextOf(original), quote);
  return found === null ? null : original.slice(found.start, found.end);
};

describe("a label printed against its value", () => {
  it("lets a value be quoted after a full stop between two letters, but keeps the stop in 7,149.60 and 1.0", () => {
    expect(spanIn("No.PO-MV-4569", "PO-MV-4569")).toBe("PO-MV-4569");
    expect(spanIn("Total 7,149.60", "149.60")).toBeNull();
    expect(spanIn("Rev 1.0", "0")).toBeNull();
    expect(spanIn("Ref 30.10.2026", "10.2026")).toBeNull();
    expect(spanIn("john.smith", "smith")).toBeNull();
    expect(spanIn("www.site.com", "site.com")).toBeNull();
  });
});

describe("matching a quote to a piece of text", () => {
  it("matches only whole words: PO-LK-4926 is found at 19 to 29 of its line, 4926 and -4926 are not, and 50 is not found in 150", () => {
    expect(findExact(matchTextOf(LINE), "PO-LK-4926")).toEqual({
      start: 19,
      end: 29,
    });
    expect(findExact(matchTextOf(LINE), "4926")).toBeNull();
    expect(findExact(matchTextOf(LINE), "-4926")).toBeNull();
    expect(findExact(matchTextOf(LINE), "PO-LK")).toBeNull();
    expect(findExact(matchTextOf("Qty 150"), "50")).toBeNull();
    expect(findSquashed(matchTextOf("Qty 150"), "50")).toBeNull();
    expect(findExact(matchTextOf("Qty 150 or 50"), "50")).toEqual({
      start: 11,
      end: 13,
    });
  });

  it("lets a quote start or end with a bracket or a sign: (A1) and $50.00 are exact", () => {
    expect(spanIn("Bay (A1) is full", "(A1)")).toBe("(A1)");
    expect(spanIn("Pay $50.00 now", "$50.00")).toBe("$50.00");
    expect(spanIn("Pay $50.00 now", "50.00")).toBe("50.00");
  });

  it("keeps 7,149.60, 30/10/2026 and Unit 1A whole", () => {
    expect(spanIn("Total 7,149.60 USD", "7,149.60")).toBe("7,149.60");
    expect(spanIn("Total 7,149.60 USD", "149.60")).toBeNull();
    expect(spanIn("Total 7,149.60 USD", "7,149")).toBeNull();
    expect(spanIn("Date 30/10/2026.", "30/10/2026")).toBe("30/10/2026");
    expect(spanIn("Date 30/10/2026.", "10/2026")).toBeNull();
    expect(spanIn("Unit 1A", "Unit 1A")).toBe("Unit 1A");
    expect(spanIn("Unit 1A", "Unit 1")).toBeNull();
    expect(spanIn("Rev 1.0 final", "1.0")).toBe("1.0");
    expect(spanIn("Rev 1.0 final", "1")).toBeNull();
  });

  it("turns line breaks, tabs, NBSP, U+2028 and a zero-width space into one space", () => {
    const hay = matchTextOf("a\n\tb\u00A0c\u2028d\u200Be  f");
    expect(hay.text).toBe("a b c d e f");
    expect(matchTextOf("  x\u0085 y  ").text).toBe("x y");
    expect(findExact(hay, "b\nc")).toEqual({ start: 3, end: 6 });
    expect(hay.source[hay.text.indexOf("c")]).toBe(5);
  });

  it("squashes case, spacing, punctuation and fullwidth digits: PO-IN-4807. matches po in 4807", () => {
    const hay = matchTextOf("Ref PO-IN-4807.");
    expect(findExact(hay, "po in 4807")).toBeNull();
    expect(findSquashed(hay, "po in 4807")).toEqual({ start: 4, end: 14 });
    expect(findSquashed(hay, "po in \uFF14\uFF18\uFF10\uFF17")).toEqual({
      start: 4,
      end: 14,
    });
    expect(findSquashed(hay, "$")).toBeNull();
    expect(findSquashed(hay, "---")).toBeNull();
    expect(matchTextOf("\u0130x").squash).toBe(
      "i\u0307x".replace(/\u0307/u, ""),
    );
  });

  it("finds a close match at one edit in 10 squashed characters, and does not try 9", () => {
    const budget = { left: 1_000_000 };
    const hay = matchTextOf("Item ABCDEFGHIJ here");
    expect(findClose(hay, "ABCDEFGHXJ", budget)).toEqual({ start: 5, end: 15 });
    expect(budget.left).toBeLessThan(1_000_000);
    const short = matchTextOf("Item ABCDEFGHI here");
    expect(findClose(short, "ABCDEFGHX", budget)).toBeNull();
    // Two edits in 10 characters is a similarity of 0.8.
    expect(findClose(hay, "ABCDEFGXXJ", budget)).toBeNull();
    // The match is widened to the whole word it touches.
    const word = matchTextOf("Item ABCDEFGHIJ-2 here");
    expect(findClose(word, "ABCDEFGHXJ", budget)).toEqual({
      start: 5,
      end: 17,
    });
  });

  it("finds no close match once the work budget is spent", () => {
    const hay = matchTextOf("Item ABCDEFGHIJ here");
    const cost = 10 * hay.squash.length;
    const short = { left: cost - 1 };
    expect(findClose(hay, "ABCDEFGHXJ", short)).toBeNull();
    expect(short.left).toBe(0);
    // With the work paid for, the same call finds it.
    expect(findClose(hay, "ABCDEFGHXJ", { left: cost })).not.toBeNull();
    // Nothing is left for the next field either.
    expect(findClose(hay, "ABCDEFGHXJ", short)).toBeNull();
  });
});

interface Cell {
  edits: number;
  start: number;
}

const cellAt = (cells: readonly Cell[], at: number): Cell => {
  const cell = cells[at];
  if (cell === undefined) throw new RangeError(`No cell at ${String(at)}`);
  return cell;
};

/**
 * The close match as it was first written, with an object for each step: the
 * edit distance of the quote against every place in a text of single letters,
 * the first best end winning, and a tie between paths going to the diagonal,
 * then the step along the text, then the step along the quote.
 */
function referenceClose(hay: string, quote: string): Span | null {
  const m = quote.length;
  let column: Cell[] = Array.from({ length: m + 1 }, (_, i) => ({
    edits: i,
    start: 0,
  }));
  let best: { edits: number; start: number; end: number } | null = null;
  for (let j = 1; j <= hay.length; j++) {
    const next: Cell[] = [{ edits: 0, start: j }];
    for (let i = 1; i <= m; i++) {
      const diagonal = cellAt(column, i - 1);
      const left = cellAt(column, i);
      const up = cellAt(next, i - 1);
      const same = quote.charAt(i - 1) === hay.charAt(j - 1);
      const choices: Cell[] = [
        { edits: diagonal.edits + (same ? 0 : 1), start: diagonal.start },
        { edits: up.edits + 1, start: up.start },
        { edits: left.edits + 1, start: left.start },
      ];
      next.push(choices.reduce((a, b) => (b.edits < a.edits ? b : a)));
    }
    column = next;
    const last = cellAt(column, m);
    if (best === null || last.edits < best.edits) {
      best = { edits: last.edits, start: last.start, end: j };
    }
  }
  if (best === null || (m - best.edits) / m < 0.9) return null;
  return { start: 2 * best.start, end: 2 * (best.end - 1) + 1 };
}

describe("the close match", () => {
  it("gives the answers of the first, plainer version on texts that tie often", () => {
    let seed = 12345;
    const random = (below: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % below;
    };
    const letters = (count: number): string =>
      Array.from({ length: count }, () => "abc".charAt(random(3))).join("");
    let found = 0;
    for (let round = 0; round < 300; round++) {
      // Every other round is a text that repeats, where many places tie.
      const hay = round % 2 === 0 ? letters(40 + random(40)) : "ab".repeat(30);
      const from = random(hay.length - 14);
      const cut = hay.slice(from, from + 10 + random(5));
      const at = random(cut.length);
      // No edit, one letter changed, one left out or one added.
      const quote =
        [
          cut,
          cut.slice(0, at) + "d" + cut.slice(at + 1),
          cut.slice(0, at) + cut.slice(at + 1),
          cut.slice(0, at) + "d" + cut.slice(at),
        ][random(4)] ?? cut;
      // A letter is a word, so that no match is widened.
      const spaced = hay.split("").join(" ");
      const expected = referenceClose(hay, quote);
      const actual = findClose(matchTextOf(spaced), quote, { left: 1_000_000 });
      expect(actual, `${hay} / ${quote}`).toEqual(expected);
      if (expected !== null) found += 1;
    }
    // Most rounds must find something, or the comparison proves nothing.
    expect(found).toBeGreaterThan(150);
  });
});

describe("the work of finding a quote in a text", () => {
  // One long word: every hit of the quote cuts it, so a search walks them all.
  const word = matchTextOf("a".repeat(5_000));
  const quote = quoteOf("a".repeat(100));

  it("takes the length of the quote from the budget for each hit that cuts a word", () => {
    const budget = { left: 1_000 };
    expect(
      exactIn(matchTextOf("Qty 150 or 50"), quoteOf("50"), budget),
    ).toEqual({ start: 11, end: 13 });
    // The hit inside 150 costs 2. The hit at 50 is returned and costs nothing.
    expect(budget.left).toBe(998);
    // With nothing left, a hit that cuts no word is still returned.
    const empty = { left: 0 };
    expect(exactIn(matchTextOf("Qty 50"), quoteOf("50"), empty)).toEqual({
      start: 4,
      end: 6,
    });
  });

  it("finds nothing more once the hits that cut a word have spent the budget", () => {
    const exact = { left: 1_000 };
    expect(exactIn(word, quote, exact)).toBeNull();
    expect(exact.left).toBe(0);
    const squashed = { left: 1_000 };
    expect(squashedIn(word, quote, squashed)).toBeNull();
    expect(squashed.left).toBe(0);
  });

  it("counts a quote as found as often as it is asked for once the budget is spent", () => {
    const budget = { left: 1_000 };
    expect(countIn(word, quote, 2, budget)).toBe(2);
    expect(budget.left).toBe(0);
    expect(countIn(matchTextOf("Qty 150 or 50"), quoteOf("50"), 2)).toBe(1);
  });
});
