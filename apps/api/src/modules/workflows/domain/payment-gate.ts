import {
  compareDecimal,
  isDecimalString,
  multiplyDecimal,
  roundToCents,
  sumDecimal,
  type PaymentType,
} from "@orderpilot/shared";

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
 * Null when the order asks for none, and null too when either figure is not a
 * decimal string, which the caller treats as its own refusal.
 */
export function prepaymentDueOf(
  total: string,
  prepaymentPercent: string,
): string | null {
  if (!isDecimalString(total) || !isDecimalString(prepaymentPercent)) {
    return null;
  }
  const due = roundToCents(
    multiplyDecimal(multiplyDecimal(total, prepaymentPercent), "0.01"),
  );
  return compareDecimal(due, "0") > 0 ? due : null;
}

/** Whether this much, confirmed against the gate, covers the prepayment due. */
export function covers(total: string, due: string | null): boolean {
  return due !== null && compareDecimal(total, due) >= 0;
}
