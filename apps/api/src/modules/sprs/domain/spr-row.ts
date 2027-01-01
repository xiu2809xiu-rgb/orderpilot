import {
  multiplyDecimal,
  roundToCents,
  type Role,
  type SprQuery,
  type SprRow,
} from "@orderpilot/shared";
import { maskCost } from "../../governance/domain/masking.js";
import type { SearchFields } from "../../master-data/domain/search.js";
import type { SprFacts } from "./spr-facts.js";

/** What master data calls the things that an SPR only has the numbers of. */
export interface SprNames {
  readonly items: ReadonlyMap<
    string,
    {
      readonly description: string;
      readonly partNumber: string;
      readonly brand: string;
    }
  >;
  readonly vendors: ReadonlyMap<string, string>;
}

/**
 * A row of the list as one role may see it. The amount is the quantity times
 * the unit cost, to the cent, so it hides with the cost. The list works on
 * these rows from its first step to its last: what a role may not see cannot
 * decide which rows it gets, or in which order (ADR 0129).
 */
export function sprRowOf(facts: SprFacts, names: SprNames, role: Role): SprRow {
  const card = names.items.get(facts.itemNo);
  return {
    recordNo: facts.recordNo,
    source: facts.source,
    state: facts.state,
    held: facts.held,
    item: {
      no: facts.itemNo,
      description: card?.description ?? null,
      partNumber: card?.partNumber ?? null,
      brand: card?.brand ?? null,
    },
    vendor: {
      no: facts.vendorNo,
      name: names.vendors.get(facts.vendorNo) ?? null,
    },
    quantity: facts.quantity,
    amount: maskCost(
      role,
      roundToCents(multiplyDecimal(facts.quantity, facts.unitCost)),
    ),
    currencyCode: facts.currencyCode,
    requestedBy: facts.requestedBy,
    requestedAt: facts.requestedAt,
    needBy: facts.needBy,
    purchaseOrderNo: facts.purchaseOrderNo,
  };
}

/** Whether a row passes the filters. The source is kept apart, because the list counts the samples too. */
export const passes = (
  { state, item, vendor }: SprRow,
  query: Pick<SprQuery, "state" | "brand" | "vendorNo">,
): boolean =>
  (!query.state || state === query.state) &&
  (!query.brand || item.brand === query.brand) &&
  (!query.vendorNo || vendor.no === query.vendorNo);

/** What the search box looks in: every number and name on a row, and no figure. */
export function sprSearchFields({
  recordNo,
  item,
  vendor,
  purchaseOrderNo,
}: SprRow): SearchFields {
  return {
    text: [
      recordNo,
      item.no,
      item.description,
      item.partNumber,
      vendor.no,
      vendor.name,
      purchaseOrderNo,
    ].filter((text) => text !== null),
  };
}
