import {
  compareDecimal,
  isDecimalString,
  multiplyDecimal,
  roundToCents,
  sumDecimal,
  type PaymentType,
} from "@orderpilot/shared";
import { ConflictError } from "../../../common/domain-error.js";

/** The payment types the gate counts. A deposit or a balance never opens it. */
export const GATE_TYPES: readonly PaymentType[] = [
  "prepayment",
  "full-payment",
];

/** Everything confirmed against the gate: prepayments and full payments only. */
export function gateTotal(
  payments: readonly { paymentType: PaymentType; amount: string }[],
): string {
  return sumDecimal(
    payments
      .filter((paid) => GATE_TYPES.includes(paid.paymentType))
      .map((paid) => paid.amount),
  );
}

/**
 * The prepayment the gate waits for: the percent of the total, to the cent.
 * Null only when the order asks for none. A figure that is not a decimal
 * string, or a due amount too large to hold, is refused, never read as
 * "nothing due", which would open the gate.
 */
export function prepaymentDueOf(
  total: string,
  prepaymentPercent: string,
): string | null {
  if (!isDecimalString(total) || !isDecimalString(prepaymentPercent)) {
    throw new ConflictError("The order's total or prepayment is not a number.");
  }
  // The percent is scaled first, so up to 100% the product is no larger than the total.
  const product = multiplyDecimal(
    total,
    multiplyDecimal(prepaymentPercent, "0.01"),
  );
  // Past 100%, or once rounding up adds a digit, it may not fit.
  const due = isDecimalString(product) ? roundToCents(product) : product;
  if (!isDecimalString(due)) {
    throw new ConflictError("The prepayment due is too large to hold.");
  }
  return compareDecimal(due, "0") > 0 ? due : null;
}

/** Whether this much, confirmed against the gate, covers the prepayment due. */
export function covers(total: string, due: string | null): boolean {
  return due !== null && compareDecimal(total, due) >= 0;
}
