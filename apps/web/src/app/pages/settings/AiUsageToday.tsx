import { useTranslation } from "react-i18next";
import { ErrorPanel } from "@/components/common";
import { SettingRow } from "@/components/parts/SettingRow";
import { useAiGetUsageToday } from "@/lib/api/generated/endpoints/ai/ai";
import { Bone } from "../../shell/skeletons/Bone";

/** A plain bar of how much of a limit is used. A limit of 0 draws it full: nothing is allowed. */
function Meter({
  label,
  used,
  limit,
  text,
}: {
  label: string;
  used: number;
  limit: number;
  text: string;
}) {
  const share = limit <= 0 ? 100 : Math.min(100, (used / limit) * 100);
  return (
    <div className="grid gap-s1">
      <p className="fs-14 tabular-nums">{text}</p>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share)}
        aria-valuetext={text}
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${String(share)}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Today's calls and estimated cost of the real AI against the two daily
 * limits, for the System admin. The server decides every figure and every
 * limit: this row only draws them. With the mock no limit applies, and when
 * the day's use cannot be read the server is refusing real calls, so the row
 * says that instead of drawing zeros.
 */
export function AiUsageToday() {
  const { t } = useTranslation("settings");
  const usage = useAiGetUsageToday({ query: { retry: false } });
  const today = usage.data?.data;

  return (
    <SettingRow
      label={t("ai.usage.label")}
      description={t("ai.usage.description")}
      align="start"
    >
      {usage.isPending ? (
        <div role="status">
          <span className="sr-only">{t("ai.usage.loading")}</span>
          <Bone className="h-10 w-80 max-w-full sm:h-5" />
        </div>
      ) : !today ? (
        <ErrorPanel
          error={usage.error}
          onRetry={() => {
            void usage.refetch();
          }}
        />
      ) : today.mock ? (
        <p className="fs-14 text-muted-foreground">{t("ai.usage.mock")}</p>
      ) : !today.readable ? (
        <p role="alert" className="fs-14">
          {t("ai.usage.unreadable")}
        </p>
      ) : (
        <div className="grid gap-s3">
          <Meter
            label={t("ai.usage.callsMeter")}
            used={today.calls}
            limit={today.callLimit}
            text={t("ai.usage.calls", {
              used: today.calls,
              limit: today.callLimit,
            })}
          />
          {today.costEstimated ? (
            <Meter
              label={t("ai.usage.costMeter")}
              used={Number(today.costUsd)}
              limit={Number(today.costLimitUsd)}
              text={t("ai.usage.cost", {
                used: today.costUsd,
                limit: today.costLimitUsd,
              })}
            />
          ) : (
            <p className="fs-14 text-muted-foreground">
              {t("ai.usage.noPrices")}
            </p>
          )}
          <p className="fs-12 text-muted-foreground">
            {t("ai.usage.footnote")}
          </p>
        </div>
      )}
    </SettingRow>
  );
}
