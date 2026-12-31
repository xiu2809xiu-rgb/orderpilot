import type { SalesOrderDetail } from "@orderpilot/shared";
import { Mail, TriangleAlert } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { DraftRights } from "./useDraftRights";

/** Which sentence an order that is not a submitted one gets. */
function orderSentence(detail: SalesOrderDetail | undefined) {
  if (!detail) return null;
  if (detail.captureState === null) return "sample";
  return detail.captureState === "submitted" ? null : detail.captureState;
}

/**
 * The top of the panel: what a message is, what is different about this order,
 * the way to start one, and what this person or this server cannot do.
 */
export function MessagesNotes({
  detail,
  rights,
  sendingEnabled,
  headingRef,
  offersRequest,
  hasTask,
  onNew,
  onRevise,
}: {
  detail: SalesOrderDetail | undefined;
  rights: DraftRights;
  sendingEnabled: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  /** Whether a short order is offered the request: none has today's quantities, and no task offers it. */
  offersRequest: boolean;
  /** Asking for a revised PO is this person's open task. */
  hasTask: boolean;
  onNew: () => void;
  onRevise: () => void;
}) {
  const { t } = useTranslation("drafts");
  const sentence = orderSentence(detail);
  return (
    <>
      <div className="space-y-1">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="fs-14 rounded-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {t("title")}
        </h2>
        <p className="fs-14 max-w-[72ch] text-muted-foreground">{t("intro")}</p>
        {sentence ? (
          <p className="fs-14 max-w-[72ch] text-muted-foreground">
            {t(`order.${sentence}`)}
          </p>
        ) : null}
      </div>
      {rights.create ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:min-h-11 max-sm:w-full"
          onClick={onNew}
        >
          <Mail aria-hidden="true" />
          {t("new")}
        </Button>
      ) : null}
      {rights.create && offersRequest && detail?.shortage ? (
        <div className="fs-14 flex flex-wrap items-center gap-x-s2 gap-y-1 rounded-md border border-warning/40 bg-warning-surface p-s2">
          <p className="flex items-start gap-2">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-warning"
            />
            {t("shortage.line")}
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-9 whitespace-normal max-sm:min-h-11 max-sm:w-full"
            onClick={onRevise}
          >
            {t("shortage.action")}
          </Button>
        </div>
      ) : null}
      {sendingEnabled ? null : (
        <p className="fs-14 max-w-[72ch]">
          {t(hasTask ? "sendingOffWithTask" : "sendingOff")}
        </p>
      )}
      {rights.edit && rights.send ? null : (
        <p className="fs-14 max-w-[72ch] text-muted-foreground">
          {t("readOnly")}
        </p>
      )}
    </>
  );
}
