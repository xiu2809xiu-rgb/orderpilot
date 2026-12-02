import type { CheckResult } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";

/**
 * Which PO version a check ran on, as the last line under the check's title.
 * A result that holds the number says it. A result that holds none says so
 * only on an order that has moved past its first version: until then every
 * result ran on the only version there is, and a sample or a draft has none.
 */
export function CheckPoVersion({
  check,
  currentPoVersionNo,
}: {
  check: CheckResult;
  /** The PO version the order is at now, or null when it has none (a sample, a draft). */
  currentPoVersionNo: number | null;
}) {
  const { t } = useTranslation("directions-orders");
  if (typeof check.poVersionNo === "number") {
    return (
      <p className="fs-12 text-muted-foreground">
        {t("order.checks.ranOn", { n: check.poVersionNo })}
      </p>
    );
  }
  if (currentPoVersionNo !== null && currentPoVersionNo > 1) {
    return (
      <p className="fs-12 text-muted-foreground">
        {t("order.checks.notRecorded")}
      </p>
    );
  }
  return null;
}
