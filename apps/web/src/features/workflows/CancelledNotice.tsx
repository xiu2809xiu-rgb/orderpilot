import type { OrderCancellation } from "@orderpilot/shared";
import { Ban } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "./format";

/**
 * Says an order was cancelled, when and why (#251, point 5), above its steps.
 * It takes focus only straight after this person cancelled it, because the
 * card they were working in has gone; a later visit leaves focus alone.
 */
export function CancelledNotice({
  cancelled,
  focusOnMount,
}: {
  cancelled: OrderCancellation;
  focusOnMount: boolean;
}) {
  const { t } = useTranslation("workflows");
  const titleId = useId();
  const region = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusOnMount) region.current?.focus();
  }, [focusOnMount]);
  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="grid grid-cols-[1rem_1fr] items-start gap-x-3 gap-y-1 border border-border bg-muted px-3.5 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      style={{ borderRadius: "var(--radius-card)" }}
    >
      <Ban aria-hidden="true" className="mt-0.5 size-4 text-muted-foreground" />
      <div className="fs-14 min-w-0 space-y-1">
        <h2 id={titleId} className="font-medium text-foreground">
          {t("cancel.notice.title", { date: formatDateTime(cancelled.at) })}
        </h2>
        <p>{t("cancel.notice.reason", { reason: cancelled.reason })}</p>
      </div>
    </section>
  );
}
