import {
  addDecimal,
  compareDecimal,
  isDecimalString,
  lineAmount,
  sumDecimal,
} from "@orderpilot/shared";
import type { Spot } from "./evidence-verifier.js";

// Checks of one PO against itself, in exact decimals. They never throw, and a
// check that cannot run says so (null) instead of passing: the scorer then
// caps what the check guards (ADR 0078, decision 9). There is no tolerance: 3
// x 0.335 is 1.01 and not 1.00, and a person looks at the difference.

export interface LineNumbers {
  readonly quantity: string | null;
  readonly unitPrice: string | null;
  readonly amount: string | null;
}

export interface TotalNumbers {
  readonly subtotal: string | null;
  readonly tax: string | null;
  readonly freight: string | null;
  readonly total: string | null;
}

export interface TotalsCheck {
  readonly subtotal: boolean | null;
  readonly total: boolean | null;
  /** What the lines were compared with: the subtotal if one is printed, else the total. */
  readonly linesComparedWith: "subtotal" | "total" | null;
}

const NOT_CHECKED: TotalsCheck = {
  subtotal: null,
  total: null,
  linesComparedWith: null,
};

const SUPPLIER = /\bspectra\b/i;

export class PoCrossChecks {
  /** True when quantity times unit price is the amount, to the cent. Null when it cannot be said. */
  multiplies(line: LineNumbers): boolean | null {
    const { quantity, unitPrice, amount } = line;
    if (quantity === null || unitPrice === null || amount === null) return null;
    if (!isDecimalString(amount)) return null;
    const expected = lineAmount(quantity, unitPrice);
    return expected === null ? null : compareDecimal(expected, amount) === 0;
  }

  /**
   * The line amounts against the subtotal, and the total against the lines
   * with tax and freight. A missing tax or freight counts as 0. Nothing is
   * checked when there is no line, a line amount is missing, or a sum is too
   * large to hold (sumDecimal returns more than 15 digits unchecked, and
   * compareDecimal would then throw).
   */
  addsUp(
    lineAmounts: readonly (string | null)[],
    totals: TotalNumbers,
  ): TotalsCheck {
    const amounts = lineAmounts.filter((a): a is string => a !== null);
    if (amounts.length === 0 || amounts.length !== lineAmounts.length) {
      return NOT_CHECKED;
    }
    const printed = [totals.subtotal, totals.tax, totals.freight, totals.total];
    if (
      ![...amounts, ...printed.filter((p): p is string => p !== null)].every(
        isDecimalString,
      )
    ) {
      return NOT_CHECKED;
    }
    const sum = sumDecimal(amounts);
    if (!isDecimalString(sum)) return NOT_CHECKED;
    const base = totals.subtotal ?? sum;
    // Each addition is checked on its own: a result past 15 digits would make
    // the next addDecimal throw.
    const withTax = addDecimal(base, totals.tax ?? "0");
    if (!isDecimalString(withTax)) return NOT_CHECKED;
    const withCharges = addDecimal(withTax, totals.freight ?? "0");
    if (!isDecimalString(withCharges)) return NOT_CHECKED;
    const totalMatches =
      totals.total === null
        ? null
        : compareDecimal(withCharges, totals.total) === 0;
    if (totals.subtotal === null) {
      return {
        subtotal: null,
        total: totalMatches,
        linesComparedWith: "total",
      };
    }
    return {
      subtotal: compareDecimal(sum, totals.subtotal) === 0,
      total: totalMatches,
      linesComparedWith: "subtotal",
    };
  }

  /**
   * True when a line's quantity and prices sit on the rows of its own part
   * number and description. A wrapped or vertically centred row passes. A whole
   * set of numbers shifted to another item's row does not.
   */
  rowsAgree(own: readonly Spot[], others: readonly Spot[]): boolean | null {
    const first = own[0];
    if (first === undefined) return null;
    if (own.some((spot) => spot.page !== first.page)) return false;
    const rows = own.map((spot) => spot.row);
    const low = Math.min(...rows);
    const high = Math.max(...rows);
    return others.every(
      (spot) => spot.page === first.page && spot.row >= low && spot.row <= high,
    );
  }

  namesSupplier(customerName: string | null): boolean {
    return customerName !== null && SUPPLIER.test(customerName);
  }
}
