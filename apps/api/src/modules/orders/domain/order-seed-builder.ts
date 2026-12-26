import {
  ORDER_MAX_LINES,
  ORDER_PO_MAX_LENGTH,
  ORDER_PRICE_PATTERN,
  ORDER_QUANTITY_PATTERN,
  ORDER_SEED_BLOCKING_PROBLEMS,
  shipmentIsBeforeOrder,
  type OrderSeed,
  type OrderSeedLine,
  type OrderSeedLineProblem,
  type OrderSeedProblem,
} from "@orderpilot/shared";
import { z } from "zod";
import type {
  OrderSourceFacts,
  OrderSourceLine,
} from "../../documents/document-order-source.service.js";
import { normalisePoNumber } from "./po-number.js";
import type { PoMasterMatcher } from "./po-master-match.js";

const isoDate = z.iso.date();

/** Text with its ends trimmed, or null when nothing is left. */
function trimmedOrNull(raw: string | null): string | null {
  const text = raw?.trim() ?? "";
  return text === "" ? null : text;
}

/** A date the order can hold, or null: a value that is not a calendar day is as good as missing. */
function dayOf(raw: string | null): string | null {
  const parsed = isoDate.safeParse(raw?.trim() ?? "");
  return parsed.success ? parsed.data : null;
}

/** Third or fourth decimal that is not zero: the order holds two, so the figure is the person's to type. */
const MORE_DECIMALS = /^\d{1,15}\.\d{2}(\d{1,2})$/;

interface Figure {
  value: string | null;
  problem: OrderSeedLineProblem | null;
}

/**
 * The order's own patterns judge a figure (ADR 0087): what they accept is used
 * exactly as it is, and nothing is rounded or shortened. What they refuse is
 * left empty with a problem that says why.
 */
function figureOf(
  raw: string | null,
  pattern: RegExp,
  missing: OrderSeedLineProblem,
  invalid: OrderSeedLineProblem,
  tooPrecise: OrderSeedLineProblem | null,
): Figure {
  const text = raw?.trim() ?? "";
  // The confirm rules make a missing figure unreachable for a CONFIRMED
  // document; the branch stays so a future change cannot seed a blank as zero.
  if (text === "") return { value: null, problem: missing };
  if (pattern.test(text)) return { value: text, problem: null };
  const extra = MORE_DECIMALS.exec(text)?.[1];
  if (tooPrecise !== null && extra !== undefined && /[1-9]/.test(extra))
    return { value: null, problem: tooPrecise };
  return { value: null, problem: invalid };
}

/**
 * Builds the seed of an order from the finals of a confirmed customer PO. It
 * judges the facts it is given and reads nothing: matching comes from the
 * matcher it is handed. Nothing is saved, and no value is ever rounded.
 */
export class OrderSeedBuilder {
  constructor(private readonly matcher: PoMasterMatcher) {}

  build(facts: OrderSourceFacts, confirmedByName: string | null): OrderSeed {
    const header = facts.header;
    const problems: OrderSeedProblem[] = [];

    const poText =
      header.poNumber === null ? "" : normalisePoNumber(header.poNumber);
    if (poText === "") problems.push("po_number_missing");
    else if (poText.length > ORDER_PO_MAX_LENGTH)
      problems.push("po_number_too_long");

    const currency = header.currency?.trim().toUpperCase() ?? null;
    if (currency !== "USD") problems.push("currency_not_usd");

    if (facts.lines.length === 0) problems.push("no_lines");
    if (facts.lines.length > ORDER_MAX_LINES) problems.push("too_many_lines");

    const orderDate = dayOf(header.poDate);
    if (orderDate === null) problems.push("po_date_missing");
    let shipmentDate = dayOf(header.requiredDate);
    if (
      shipmentDate !== null &&
      orderDate !== null &&
      shipmentIsBeforeOrder(orderDate, shipmentDate)
    ) {
      shipmentDate = null;
      problems.push("dates_out_of_order");
    }

    return {
      document: {
        id: facts.documentId,
        version: facts.version,
        fileName: facts.fileName,
        confirmedAt: (facts.confirmedAt ?? new Date(0)).toISOString(),
        confirmedByName,
        warnings: [...facts.warnings],
      },
      externalDocumentNo: poText === "" ? null : poText,
      orderDate,
      shipmentDate,
      currencyCode: trimmedOrNull(header.currency),
      customer: this.matcher.customer(
        header.customerNumber,
        header.customerName,
      ),
      lines: facts.lines.map((line) => this.lineOf(line)),
      problems,
      blocked: problems.some((problem) =>
        (ORDER_SEED_BLOCKING_PROBLEMS as readonly string[]).includes(problem),
      ),
    };
  }

  private lineOf(line: OrderSourceLine): OrderSeedLine {
    const problems: OrderSeedLineProblem[] = [];
    const part = line.partNumber?.trim() ?? "";
    if (part === "") problems.push("part_number_missing");
    const quantity = figureOf(
      line.quantity,
      ORDER_QUANTITY_PATTERN,
      "quantity_missing",
      "quantity_invalid",
      null,
    );
    const price = figureOf(
      line.unitPrice,
      ORDER_PRICE_PATTERN,
      "price_missing",
      "price_invalid",
      "price_more_decimals",
    );
    for (const figure of [price, quantity])
      if (figure.problem !== null) problems.push(figure.problem);
    return {
      lineIndex: line.lineIndex,
      partNumber: part === "" ? null : part,
      description: trimmedOrNull(line.description),
      quantity: quantity.value,
      unitPrice: price.value,
      printedQuantity: line.quantity,
      printedUnitPrice: line.unitPrice,
      item: this.matcher.item(part === "" ? null : part, line.description),
      problems,
    };
  }
}

/**
 * How much of what the seed matched the person kept, for the audit row. A
 * multiset count, so a dropped, added or reordered line cannot make it lie:
 * every saved line uses up at most one matched item of the PO.
 */
export function countKeptMatches(
  seed: OrderSeed,
  savedCustomerNo: string,
  savedItemNos: readonly string[],
): { customerMatched: boolean; linesMatched: number } {
  const pool = new Map<string, number>();
  for (const line of seed.lines) {
    const no = line.item.matchedNo;
    if (no !== null) pool.set(no, (pool.get(no) ?? 0) + 1);
  }
  let linesMatched = 0;
  for (const itemNo of savedItemNos) {
    const left = pool.get(itemNo) ?? 0;
    if (left > 0) {
      pool.set(itemNo, left - 1);
      linesMatched += 1;
    }
  }
  return {
    customerMatched:
      seed.customer.matchedNo !== null &&
      seed.customer.matchedNo === savedCustomerNo,
    linesMatched,
  };
}
