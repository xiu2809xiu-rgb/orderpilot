import {
  addDecimal,
  compareDecimal,
  multiplyDecimal,
  subtractDecimal,
  type SprBasis,
} from "@orderpilot/shared";

/** The Business Central figures for one item, plus what the order wants of it. */
export interface StockFigures {
  readonly ordered: string;
  readonly inventory: string;
  readonly qtyOnSalesOrder: string;
  readonly qtyOnPurchOrder: string;
}

function negate(value: string): string {
  return value.startsWith("-") ? value.slice(1) : `-${value}`;
}

/**
 * The SPR pre-fill: a suggestion, never a decision. It works out how short an
 * order leaves the stock and proposes buying that much, for a person to
 * approve or change.
 *
 * Only the arithmetic lives here. When to raise an SPR at all (the trigger, a
 * safety stock, rounding to the vendor's pack size, the choice of vendor) is
 * the SPR rules, which are Azri's to build.
 */
/** The order half of an SPR's basis: what this order is short of. The run rate comes from the item. */
export interface OrderShortfall extends StockFigures {
  readonly availableStock: string;
  readonly shortfall: string;
}

export const SprSuggestion = {
  /** Inventory, minus Qty. on Sales Order, plus Qty. on Purch. Order. */
  availableStock(
    figures: Pick<
      StockFigures,
      "inventory" | "qtyOnSalesOrder" | "qtyOnPurchOrder"
    >,
  ): string {
    const afterSales = addDecimal(
      figures.inventory,
      negate(figures.qtyOnSalesOrder),
    );
    return addDecimal(afterSales, figures.qtyOnPurchOrder);
  },

  /** The figures behind a suggestion, or null when the stock already covers the order. */
  fromShortfall(figures: StockFigures): OrderShortfall | null {
    const availableStock = SprSuggestion.availableStock(figures);
    const shortfall = addDecimal(figures.ordered, negate(availableStock));
    if (compareDecimal(shortfall, "0") <= 0) return null;
    return { ...figures, availableStock, shortfall };
  },

  /**
   * What to buy so that the available stock covers `targetMonths` at the run
   * rate, for the SPR form to offer (P-61). Null while no target is set
   * (`SPR_TARGET_COVER_MONTHS`), for an item that does not sell, and when the
   * stock covers the target already. Spectra's own formula is not known (A-17).
   */
  forCover(
    figures: Pick<SprBasis, "availableStock" | "runRate3m">,
    targetMonths: number | null,
  ): string | null {
    const { availableStock, runRate3m } = figures;
    if (targetMonths === null || compareDecimal(runRate3m, "0") <= 0) {
      return null;
    }
    const wanted = multiplyDecimal(String(targetMonths), runRate3m);
    const missing = subtractDecimal(wanted, availableStock);
    return compareDecimal(missing, "0") > 0 ? wholeUnitsFor(missing) : null;
  },
};

/** A quantity above zero as whole units, rounded up so that it is never too few. */
function wholeUnitsFor(quantity: string): string {
  const [whole = "0"] = quantity.split(".");
  const extra = compareDecimal(quantity, whole) > 0 ? "1" : "0";
  return addDecimal(whole, extra);
}
