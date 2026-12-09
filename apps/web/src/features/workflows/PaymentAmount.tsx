import type { MaskedField } from "@orderpilot/shared";
import { MaskedValue } from "@/components/common";
import { formatAmount } from "./format";

/**
 * An amount the server may have hidden from this role (#275). The server
 * decides; a hidden figure is drawn as the mask with its reason, and the
 * number is not in the page at all.
 */
export function PaymentAmount({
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
      {formatAmount(amount.value)} {currency}
    </>
  );
}
