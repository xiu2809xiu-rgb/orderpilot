import { Info, ScanText } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";

/**
 * The foot of the first step: what Read will do, why it is not ready yet, and
 * the one primary button of the screen.
 */
export function ReadBar({
  hint,
  disabled,
  sending,
  onRead,
  buttonRef,
}: {
  /** Why Read is off, in words, or null when it is on. */
  hint: string | null;
  disabled: boolean;
  /** The file is on its way, and the button shows it. */
  sending: boolean;
  onRead: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="fs-14 flex items-start gap-2 text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("saves")}
        </p>
        {hint ? (
          <p className="fs-14 text-muted-foreground" role="status">
            {hint}
          </p>
        ) : null}
      </div>
      <ProgressButton
        ref={buttonRef}
        type="button"
        progress={sending ? "working" : "idle"}
        disabled={disabled}
        onClick={onRead}
        className="pointer-coarse:h-11"
      >
        <ScanText aria-hidden="true" />
        {t("start")}
      </ProgressButton>
    </div>
  );
}
