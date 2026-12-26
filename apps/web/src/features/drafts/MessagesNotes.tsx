import type { SalesOrderDetail } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";

/** Which sentence an order that is not a submitted one gets. */
function orderSentence(detail: SalesOrderDetail | undefined) {
  if (!detail) return null;
  if (detail.captureState === null) return "sample";
  return detail.captureState === "submitted" ? null : detail.captureState;
}

/** The top of the panel: what a message is, and what is different about this order. */
export function MessagesNotes({
  detail,
}: {
  detail: SalesOrderDetail | undefined;
}) {
  const { t } = useTranslation("drafts");
  const sentence = orderSentence(detail);
  return (
    <div className="space-y-1">
      <h2 className="fs-14 font-semibold">{t("title")}</h2>
      <p className="fs-14 max-w-[72ch] text-muted-foreground">{t("intro")}</p>
      {sentence ? (
        <p className="fs-14 max-w-[72ch] text-muted-foreground">
          {t(`order.${sentence}`)}
        </p>
      ) : null}
    </div>
  );
}
