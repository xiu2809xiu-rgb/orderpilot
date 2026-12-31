import type { MaskedField } from "@orderpilot/shared";
import { MaskedValue } from "./MaskedValue";
import { Money } from "./Money";

/** An amount the server may have masked. A masked one has no value to show. */
export function MaskedMoney({
  field,
  currency,
}: {
  field: MaskedField;
  /** USD unless the record says another. */
  currency?: string;
}) {
  if (field.masked || field.value === null) {
    return <MaskedValue masked reason={field.reason ?? "role"} />;
  }
  return <Money value={field.value} {...(currency ? { currency } : {})} />;
}
