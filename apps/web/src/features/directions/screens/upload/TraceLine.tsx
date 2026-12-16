import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import { AlertDescription } from "@/components/kit/Alert";

/** The trace id of a failure, with a button to copy it, so a person can quote it. Nothing when there is none. */
export function TraceLine({ traceId }: { traceId: string | null | undefined }) {
  const { t: tc } = useTranslation("common");
  if (!traceId) return null;
  return (
    <AlertDescription>
      <span className="flex flex-wrap items-center gap-s2">
        <span>{tc("errors.traceId")}</span>
        <code data-numeric>{traceId}</code>
        <CopyButton value={traceId} what={tc("errors.traceId")} />
      </span>
    </AlertDescription>
  );
}
