import {
  monthsOfCoverIn,
  runRateOf,
  type Role,
  type SprDraftDetail,
  type SprStock,
} from "@orderpilot/shared";
import { maskCost } from "../../governance/domain/masking.js";
import { StockPosition } from "../../master-data/domain/stock-position.js";
import type { SprDraft, StockAtSave } from "./spr-draft.js";
import { sprRowOf, type SprNames } from "./spr-row.js";

/**
 * The stock as it was at the last save. What is worked out from it goes through
 * the rules of the item's page, so the two never say different things about the
 * same figures.
 */
function stockOf(itemNo: string, stock: StockAtSave): SprStock {
  const { inventory, qtyOnSalesOrder, qtyOnPurchOrder, sold3m, cover } = stock;
  const position = new StockPosition({ no: itemNo, ...stock }, []);
  return {
    inventory,
    qtyOnSalesOrder,
    qtyOnPurchOrder,
    availableStock: position.availableStock,
    cover: {
      state: cover,
      monthsOfCover: monthsOfCoverIn(cover, inventory, sold3m),
      sold3m,
      runRate3m: sold3m && runRateOf(sold3m),
    },
    readAt: stock.readAt.toISOString(),
  };
}

/** One draft as a role may see it: its words, its amount and its masks are those of its row in the list. */
export function sprDraftDetailOf(
  draft: SprDraft,
  names: SprNames,
  role: Role,
): SprDraftDetail {
  const { stored } = draft;
  const row = sprRowOf(draft.toFacts(), names, role);
  return {
    recordNo: row.recordNo,
    state: stored.captureState,
    item: row.item,
    vendor: row.vendor,
    quantity: row.quantity,
    unitCost: maskCost(role, stored.unitCost),
    amount: row.amount,
    currencyCode: row.currencyCode,
    reason: stored.reason,
    needBy: row.needBy,
    stock: stockOf(stored.itemNo, stored.stock),
    version: stored.version,
    createdAt: stored.createdAt.toISOString(),
    updatedAt: stored.updatedAt.toISOString(),
  };
}
