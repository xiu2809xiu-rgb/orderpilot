import {
  addDecimal,
  compareDecimal,
  isDecimalString,
  subtractDecimal,
} from "@orderpilot/shared";
import { quantityText } from "../domain/decimal-text.js";
import type { StockLevelRecord } from "../domain/records.js";
import { ConnectorError } from "../domain/system-connector.js";
import {
  stockOf,
  type ItemWire,
  type PurchaseLineWire,
  type SalesLineWire,
} from "./business-central-mapping.js";

/** What API v2.0 calls a sales order that counts as demand: Business Central's Open and Released. */
const COUNTED_STATUSES: ReadonlySet<string> = new Set(["Draft", "Open"]);

export interface StockInputs {
  readonly items: readonly ItemWire[];
  /** Header `id` and `status`: a line counts only while its order is in a counted status. */
  readonly salesOrders: readonly {
    readonly id: string;
    readonly status: string;
  }[];
  readonly salesLines: readonly SalesLineWire[];
  readonly purchaseLines: readonly PurchaseLineWire[];
}

function bad(diagnostic: string): ConnectorError {
  return new ConnectorError("bad-shape", false, undefined, diagnostic);
}

/** A quantity as a decimal string, or `bad-shape`: the sums are exact and never float. */
function decimalOf(value: number): string {
  const text = quantityText(value);
  if (!isDecimalString(text)) throw bad("quantity: not-decimal");
  return text;
}

/** What is still open on a line, never below zero: an over-shipped line demands nothing. */
function openSales(line: SalesLineWire): string {
  const open = subtractDecimal(
    decimalOf(line.quantity),
    decimalOf(line.shippedQuantity),
  );
  return compareDecimal(open, "0") < 0 ? "0" : open;
}

/** The decimal sums keep two decimals ("40.00"): a quantity is written the way quantityText writes it. */
function plain(sum: string): string {
  if (!sum.includes(".")) return sum;
  let text = sum;
  while (text.endsWith("0")) text = text.slice(0, -1);
  if (text.endsWith(".")) text = text.slice(0, -1);
  return text === "-0" || text === "" ? "0" : text;
}

function addTo(
  sums: Map<string, string>,
  itemNo: string,
  amount: string,
): void {
  sums.set(itemNo, addDecimal(sums.get(itemNo) ?? "0", amount));
}

/**
 * Qty. on Sales Order and Qty. on Purch. Order are flowfields in Business
 * Central, so they are summed here from the document lines (ADR 0102). Only
 * Item lines count, whatever a filter let through. A sales line counts while
 * its order is Draft or Open; one `In Review` is not demand yet. Items keep
 * the card order, and an item with no line has "0".
 */
export function stockLevelsOf(input: StockInputs): StockLevelRecord[] {
  const counted = new Set(
    input.salesOrders
      .filter((order) => COUNTED_STATUSES.has(order.status))
      .map((order) => order.id),
  );
  const onSales = new Map<string, string>();
  for (const line of input.salesLines) {
    if (line.lineType !== "Item" || !counted.has(line.documentId)) continue;
    addTo(onSales, line.lineObjectNumber, openSales(line));
  }
  const onPurchase = new Map<string, string>();
  for (const line of input.purchaseLines) {
    if (line.lineType !== "Item") continue;
    const open = subtractDecimal(
      decimalOf(line.quantity),
      decimalOf(line.receivedQuantity),
    );
    addTo(onPurchase, line.lineObjectNumber, open);
  }
  return input.items.map((item) =>
    stockOf(
      item.number,
      item.inventory,
      plain(onSales.get(item.number) ?? "0"),
      plain(onPurchase.get(item.number) ?? "0"),
    ),
  );
}
