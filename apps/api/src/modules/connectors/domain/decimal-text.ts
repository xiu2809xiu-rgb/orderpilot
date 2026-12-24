import { ConnectorError } from "./system-connector.js";

/** A JSON number this large has lost its decimals already, and `String` would write an exponent. */
const LARGEST = 1e15;

function checked(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) >= LARGEST) {
    throw new ConnectorError("bad-shape", false);
  }
  return value;
}

/**
 * Business Central sends amounts as JSON numbers. The app holds money as a
 * decimal string with two decimals, so a number is written the way master data
 * shows it, and a value that is not a plain number is refused rather than
 * shown as `NaN`.
 */
export function moneyText(value: number): string {
  const text = checked(value).toFixed(2);
  return text === "-0.00" ? "0.00" : text;
}

/** A whole quantity as it is, otherwise at most five decimals with no trailing zeros. */
export function quantityText(value: number): string {
  const n = checked(value);
  if (Number.isInteger(n)) return String(n === 0 ? 0 : n);
  let text = n.toFixed(5);
  while (text.endsWith("0")) text = text.slice(0, -1);
  if (text.endsWith(".")) text = text.slice(0, -1);
  return text === "-0" ? "0" : text;
}
