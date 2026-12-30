import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import {
  blockingWarning,
  CONFIRM_DOCUMENT_ID,
  whileRunning,
  type Progress,
  type Running,
} from "./reviewState";

/**
 * Confirm the document: the one primary button of the review, at the end of
 * the list where the eye finishes. Under it the page says in words what the
 * press does, "The 18 fields that read clearly will be confirmed as read", or,
 * when the button cannot be used, why not, and the button is tied to that text.
 * A document the reader says is not a PO, or that prints two currencies, is
 * named as the reason. The server decides again when it is pressed.
 */
export function ConfirmDocument({
  progress,
  warnings,
  running,
  refusal,
  onConfirm,
}: {
  progress: Progress;
  warnings: readonly string[];
  running: Running;
  /** The words of a refusal of this press, drawn under the button. */
  refusal: ReactNode;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const noteId = useId();
  const warning = blockingWarning(warnings);
  const blocked = warning
    ? t("found.confirm.warning", {
        warning: t(`found.warnings.${warning}`).replace(/\.$/, ""),
      })
    : progress.typeLeft
      ? t("found.confirm.typeLeft")
      : progress.payee === "left"
        ? t("found.confirm.payeeLeft")
        : progress.payee === "open"
          ? t("found.confirm.payeeOpen")
          : progress.left.length > 0
            ? t("found.confirm.left", { count: progress.left.length })
            : !progress.lineKept
              ? t("found.confirm.noLine")
              : null;
  const shown = whileRunning(running, CONFIRM_DOCUMENT_ID);
  return (
    <div className="flex flex-col items-start gap-2 border-t border-border px-3 py-3">
      <ProgressButton
        id={CONFIRM_DOCUMENT_ID}
        type="button"
        progress={shown.progress}
        disabled={blocked !== null || shown.disabled}
        aria-describedby={noteId}
        onClick={onConfirm}
        className="pointer-coarse:h-11"
      >
        {t("found.confirm.button")}
      </ProgressButton>
      <p id={noteId} className="fs-14 text-muted-foreground">
        {blocked ??
          (progress.asRead > 0
            ? t("found.confirm.asRead", { count: progress.asRead })
            : t("found.confirm.asReadNone"))}
      </p>
      {refusal}
    </div>
  );
}
