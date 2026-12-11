import { describe, expect, it } from "vitest";
import {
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
