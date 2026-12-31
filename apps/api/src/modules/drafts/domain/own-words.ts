import type { DraftOrder } from "./draft-order.js";
import { oneLine, tidyReference } from "./letter.js";

const ENDS_IN_A_WORD = /[\p{L}\p{N}]$/u;
/** A word or a number that is not over yet: "74" also stands in "745" and in "74,000". */
const GOES_ON = /^(?:[\p{L}\p{N}]|[.,]\d)/u;

/**
 * A text with each of these words starred out at the same length, wherever it
 * stands on its own. What is left is what somebody else wrote.
 */
export function withoutWords(text: string, words: readonly string[]): string {
  let left = text;
  // The longest first: a short name can be the start of a longer one.
  const inTurn = words
    .filter((word) => word !== "")
    .sort((a, b) => b.length - a.length);
  for (const word of inTurn) {
    let at = left.indexOf(word);
    while (at >= 0) {
      const before = left.slice(0, at);
      const after = left.slice(at + word.length);
      if (!ENDS_IN_A_WORD.test(before) && !GOES_ON.test(after)) {
        left = before + "*".repeat(word.length) + after;
      }
      at = left.indexOf(word, at + word.length);
    }
  }
  return left;
}

/** The numbers and names of an order, as a message about it writes them. */
export function ownWordsOf(
  order: Pick<
    DraftOrder,
    "orderNo" | "customerNo" | "customerName" | "customerPoReference" | "lines"
  >,
): string[] {
  return [
    order.orderNo,
    order.customerNo,
    order.customerName ?? "",
    order.customerPoReference,
    tidyReference(order.customerPoReference),
    ...order.lines.flatMap(({ itemNo, description }) => [itemNo, description]),
  ].map(oneLine);
}
