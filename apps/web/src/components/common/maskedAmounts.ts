import type { MaskedField } from "@orderpilot/shared";
import { formatMoney } from "@/lib/format";
import type { MaskReason } from "./MaskedValue";

/** An amount as text, or null when the server kept it back. */
export function amountOf(field: MaskedField, currency?: string): string | null {
  return field.masked || field.value === null
    ? null
    : formatMoney(field.value, currency);
}

/**
 * Why a whole column is hidden, or null when any cell of it can be read. A
 * column is only quietened when no row shows a value, so one readable cell
 * never hides behind a header that says otherwise.
 */
export function maskedColumnReason(
  fields: readonly MaskedField[],
): MaskReason | null {
  const first = fields[0];
  if (!first || !fields.every((field) => field.masked)) return null;
  return first.reason ?? "role";
}
