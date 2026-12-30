import { useTranslation } from "react-i18next";
import {
  compareDecimal,
  subtractDecimal,
  type CustomerDetail,
  type MaskedField,
} from "@orderpilot/shared";
import { MaskedValue } from "@/components/common";
import { formatMoney } from "@/lib/format";
import { SideFigure } from "./SideFigure";

/** The figure, or null when the server kept it back. */
const shown = (field: MaskedField): string | null =>
  field.masked ? null : field.value;

/** How far the bar is filled, from 0 to 100. A picture of the words, so a float is exact enough. */
function shareOf(used: string, limit: string): number {
  return Math.min(100, Math.max(0, (Number(used) / Number(limit)) * 100));
}

/**
 * How much of its credit limit a customer has used. The bar only draws what
 * the words say. In Business Central a limit of 0 means that there is none. A
 * role that may not see either figure sees the server's reason and no bar.
 */
export function CreditUsed({
  customer,
}: {
  customer: Pick<CustomerDetail, "balanceLcy" | "creditLimitLcy">;
}) {
  const { t } = useTranslation("master-data");
  const { balanceLcy, creditLimitLcy } = customer;
  const label = t("customer.credit.label");
  const used = shown(balanceLcy);
  const limit = shown(creditLimitLcy);
  if (used === null || limit === null) {
    const { reason } = used === null ? balanceLcy : creditLimitLcy;
    return (
      <SideFigure
        label={label}
        value={<MaskedValue masked reason={reason ?? "role"} />}
      />
    );
  }
  if (compareDecimal(limit, "0") <= 0) {
    return (
      <SideFigure
        label={label}
        value={formatMoney(used)}
        note={t("customer.credit.noLimit")}
      />
    );
  }
  const over = compareDecimal(used, limit) > 0;
  return (
    <SideFigure
      label={label}
      late={over}
      value={
        <>
          {formatMoney(used)}{" "}
          <span className="rec-side-of">
            {t("customer.credit.of", { limit: formatMoney(limit) })}
          </span>
        </>
      }
      note={
        over
          ? t("customer.credit.over", {
              amount: formatMoney(subtractDecimal(used, limit)),
            })
          : undefined
      }
    >
      <span
        className="rec-bar"
        data-over={over || undefined}
        aria-hidden="true"
      >
        <span style={{ width: `${String(shareOf(used, limit))}%` }} />
      </span>
    </SideFigure>
  );
}
