import type { OrderMatchRow, SalesOrderDetail } from "@orderpilot/shared";
import type { PoMasterMatcher } from "./po-master-match.js";

/** The parts of an order the matches need. No price is read, so none can leak. */
export type MatchableOrder = Pick<
  SalesOrderDetail,
  "customerNo" | "customerName"
> & {
  lines: readonly { lineNo: number; itemNo: string; description: string }[];
};

/**
 * The customer and each item line of an order, matched to Business Central on
 * the number the order holds and on nothing else. A look-alike name is only
 * ever listed beside it, with another number, for a person to look at.
 */
export function buildOrderMatches(
  order: MatchableOrder,
  matcher: PoMasterMatcher,
): OrderMatchRow[] {
  const customer = matcher.customerByNo(order.customerNo);
  const customerName = customer?.name ?? order.customerName;
  const rows: OrderMatchRow[] = [
    {
      kind: "customer",
      lineNo: null,
      printedNo: order.customerNo,
      printedName: order.customerName,
      matchedNo: customer?.no ?? null,
      matchedName: customer?.name ?? null,
      possibleMatches: matcher.customerLookAlikes(
        customer?.no ?? null,
        order.customerNo,
        customerName,
      ),
    },
  ];
  for (const line of order.lines.toSorted((a, b) => a.lineNo - b.lineNo)) {
    const item = matcher.itemByNo(line.itemNo);
    rows.push({
      kind: "item",
      lineNo: line.lineNo,
      printedNo: line.itemNo,
      printedName: line.description === "" ? null : line.description,
      matchedNo: item?.no ?? null,
      matchedName: item?.description ?? null,
      possibleMatches: matcher.itemLookAlikes(
        item?.no ?? null,
        line.itemNo,
        item?.description ?? line.description,
      ),
    });
  }
  return rows;
}
