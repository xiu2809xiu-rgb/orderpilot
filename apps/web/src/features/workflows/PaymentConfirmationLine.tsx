import type { OrderPayment } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { MaskedValue } from "@/components/common";
import { formatDate } from "./format";
import { PaymentAmount } from "./PaymentAmount";

/**
 * One confirmed payment: its type, amount, bank reference and date. The server
 * may have hidden the amount and the reference from this role (#275).
 */
export function PaymentConfirmationLine({
  paid,
}: {
  paid: OrderPayment["confirmations"][number];
}) {
  const { t } = useTranslation("workflows");
  return (
    <li className="rounded-xl border border-border bg-(--dx-card-work-bg) p-s2 text-sm">
      <span className="font-medium">
        {t(`payment.types.${paid.paymentType}`)}
      </span>{" "}
      <span data-numeric>
        <PaymentAmount amount={paid.amount} currency={paid.currencyCode} />
      </span>
      {" · "}
      {paid.reference.masked || paid.reference.value === null ? (
        <MaskedValue masked reason={paid.reference.reason ?? "role"} />
      ) : (
        paid.reference.value
      )}
      {" · "}
      {formatDate(paid.paidOn)}
    </li>
  );
}
