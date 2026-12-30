import type { MaskedField } from "@orderpilot/shared";
import { MaskedValue } from "@/components/common";
import { formatAmount } from "./format";

/**
 * An SPR's cost or amount, which the server may have hidden from this role
 * (#382). The server decides; a hidden figure is drawn as the mask with its
 * reason, and the number is not in the page at all. Money is written as the
 * rest of the page writes it: the currency, then the amount.
 */
export function SprMoney({
  amount,
  currency,
}: {
  amount: MaskedField;
  currency: string;
}) {
  if (amount.masked || amount.value === null) {
    return <MaskedValue masked reason={amount.reason ?? "role"} />;
  }
  return (
    <>
      {currency} {formatAmount(amount.value)}
    </>
  );
}
