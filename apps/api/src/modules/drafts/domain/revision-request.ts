import {
  compareDecimal,
  formatQuantity,
  subtractDecimal,
  sumDecimal,
} from "@orderpilot/shared";
import { addByHand, LIST_BY_HAND } from "./by-hand.js";
import { oneLine, SIGN_OFF, tidyReference } from "./letter.js";
import { withoutWords } from "./own-words.js";

/** An item that an order asks more of than we have. */
export interface ShortItem {
  readonly itemNo: string;
  readonly description: string;
  /** Over all its lines together, as the shortage is counted. */
  readonly ordered: string;
  readonly available: string;
}

interface OrderLine {
  readonly itemNo: string;
  readonly description: string;
  readonly quantity: string;
  /** What the whole order lacks of the line's item, or null when stock covers it or is not known. */
  readonly shortBy: string | null;
}

const isNone = (quantity: string): boolean =>
  compareDecimal(quantity, "0") <= 0;

/**
 * The short items of an order, in the order of its lines. `shortBy` belongs to
 * the item and stands on every line of it, so the lines of one item are added
 * up first: taken line by line, the customer would be told less than we have.
 */
export function shortItemsOf(lines: readonly OrderLine[]): ShortItem[] {
  const firstOf = new Map<string, OrderLine>();
  for (const line of lines) {
    if (!firstOf.has(line.itemNo)) firstOf.set(line.itemNo, line);
  }
  return [...firstOf.values()].flatMap(({ itemNo, description, shortBy }) => {
    if (shortBy === null) return [];
    const ordered = sumDecimal(
      lines.filter((line) => line.itemNo === itemNo).map((l) => l.quantity),
    );
    // Business Central can hold less than nothing of an item that is promised away.
    const left = subtractDecimal(ordered, shortBy);
    return [
      { itemNo, description, ordered, available: isNone(left) ? "0" : left },
    ];
  });
}

/** What a request to revise the PO may know of the order. */
export interface RevisionSource {
  readonly orderNo: string;
  readonly customerPoReference: string;
  readonly lines: readonly { readonly itemNo: string }[];
  readonly short: readonly ShortItem[];
}

/**
 * A request to revise the PO to what we can supply, at the PO's prices (ADR
 * 0049), in words for the customer. Rules write all of it, so no model decides
 * a figure that a customer reads: the AI is given these words, and an answer
 * that does not hold every line of `canSupply` as it stands is not taken.
 */
export interface RevisionWords {
  readonly subject: string;
  readonly reason: string;
  /** One line for each short item, or a line in brackets for a person to fill in. */
  readonly canSupply: readonly string[];
  readonly ask: string;
}

function lineOf(item: ShortItem): string {
  const supply = isNone(item.available)
    ? "we have none"
    : `we can supply ${formatQuantity(item.available)}`;
  return `${oneLine(item.description)} (${item.itemNo}): you ordered ${formatQuantity(item.ordered)}, ${supply}`;
}

/** As many lines as fit in `room` characters. A cut is said, for a person to complete. */
function linesOf(short: readonly ShortItem[], room: number): string[] {
  if (short.length === 0) return [LIST_BY_HAND];
  const kept: string[] = [];
  let used = 0;
  for (const line of short.map(lineOf)) {
    used += line.length;
    if (used > room) break;
    kept.push(line);
  }
  const left = short.length - kept.length;
  return left === 0 ? kept : [...kept, addByHand(left)];
}

const A_LINE_OF_OURS = /\): you ordered \d/;

/**
 * The lines as they would read now, if a message holds one that is not among
 * them: the PO was revised, or our stock moved, after it was written. Null if
 * its quantities are today's, or if it gives none.
 */
export function quantitiesNow(
  text: string,
  short: readonly ShortItem[],
): string[] | null {
  const lines = short.map(lineOf);
  return A_LINE_OF_OURS.test(withoutWords(oneLine(text), lines)) ? lines : null;
}

/** `room` is how many characters the lines of the short items may take. */
export function revisionWordsOf(
  order: RevisionSource,
  room: number,
): RevisionWords {
  const none = new Set(
    order.short
      .filter((item) => isNone(item.available))
      .map((item) => item.itemNo),
  );
  const reference = tidyReference(order.customerPoReference);
  const thanks = `Thank you for your order ${reference} (our reference ${order.orderNo}).`;
  const canSupply = linesOf(order.short, room);
  // A PO cannot be revised to nothing at all.
  if (none.size > 0 && order.lines.every((line) => none.has(line.itemNo))) {
    return {
      subject: `About your order ${reference}`,
      reason: `${thanks} We have none of it in stock:`,
      canSupply,
      ask: "Please tell us how you would like to go on with this order.",
    };
  }
  const wanted =
    none.size === 0
      ? "a revised PO with these quantities"
      : "a revised PO with these quantities, without the items we have none of";
  return {
    subject: `Please revise your order ${reference}`,
    reason: `${thanks} We do not have enough stock for all of it:`,
    canSupply,
    // Nothing is said of the date or of anything else on the PO: that would promise it.
    ask: `Please send us ${wanted}, under the same PO number and at the same prices.`,
  };
}

/** The whole message, as a person starts it and as the Mock AI writes it. */
export function revisionBodyOf(words: RevisionWords): string {
  return [
    "Hello,",
    "",
    words.reason,
    ...words.canSupply.map((line) => `- ${line}`),
    "",
    words.ask,
    "",
    SIGN_OFF,
  ].join("\n");
}
