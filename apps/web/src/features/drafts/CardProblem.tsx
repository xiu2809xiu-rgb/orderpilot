import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";

/** What went wrong, in the card it belongs to, with the trace id and the way on. */
export function CardProblem({
  text,
  traceId,
  children,
}: {
  text: string;
  traceId: string | undefined;
  children?: ReactNode;
}) {
  const { t } = useTranslation("common");
  return (
    <div
      role="alert"
      className="fs-14 space-y-s2 rounded-md border border-destructive/50 bg-(--destructive-surface) p-s2"
    >
      <p className="flex items-start gap-2">
        <CircleAlert
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-destructive"
        />
        <span className="max-w-[72ch]">{text}</span>
      </p>
      {traceId ? (
        <p className="fs-12 flex flex-wrap items-center gap-1 text-muted-foreground">
          {t("errors.traceId")}:{" "}
          <code className="font-mono break-all">{traceId}</code>
          <CopyButton value={traceId} what={t("errors.traceId")} />
        </p>
      ) : null}
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}
