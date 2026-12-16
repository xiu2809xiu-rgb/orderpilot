import { CircleCheck, Pencil, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/kit/Badge";
import { formatDayTime } from "@/lib/format";
import { lowering, type FoundField } from "./foundFields";
import { mayConfirm } from "./reviewState";

/**
 * What stands against a field: for a decided one, who decided and when, with
 * what was read kept beside it; for an uncertain one nobody has decided,
 * "Requires approval"; for a clear one, a quiet "Not confirmed yet". The
 * reasons of an uncertain field stay, and a decided one says which of them the
 * person's own value cleared, so a reason is never shown as a fact once it is
 * no longer true. The decision is the person's: nothing here is AI approval.
 */
export function FoundFieldStatus({ field }: { field: FoundField }) {
  const { t } = useTranslation("directions-intake");
  const { review } = field;
  const decided = review.status !== "PENDING";
  const reasons = field.uncertain ? lowering(field) : [];
  const time = review.reviewedAt ? formatDayTime(review.reviewedAt) : "";
  const typed = review.status === "CORRECTED" && field.value === null;
  return (
    <>
      {decided ? (
        <p className="fs-14 flex items-start gap-1.5 text-foreground">
          {review.status === "CORRECTED" ? (
            <Pencil aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          ) : (
            <CircleCheck
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
          )}
          <span>
            {t(
              typed
                ? "found.row.typed"
                : review.status === "CORRECTED"
                  ? "found.row.corrected"
                  : "found.row.confirmed",
              { time },
            )}
          </span>
        </p>
      ) : field.uncertain ? (
        <Badge variant="warning" size="lg">
          <Sparkles aria-hidden="true" />
          {t("found.row.requires")}
        </Badge>
      ) : (
        <p className="fs-14 text-muted-foreground">
          {t("found.row.notConfirmedYet")}
        </p>
      )}
      {review.status === "CORRECTED" && !typed ? (
        <p className="fs-14 break-words text-muted-foreground">
          {t("found.row.readAs", { text: field.value })}
        </p>
      ) : null}
      {reasons.length > 0 ? (
        <ul className="fs-14 flex flex-col gap-0.5 text-muted-foreground">
          {reasons.map((reason) => (
            <li key={reason}>
              {decided
                ? t("found.row.reason", {
                    reason: t(`found.reasons.${reason}`),
                    when: t(
                      review.clearedReasons.includes(reason)
                        ? "found.row.afterCorrection"
                        : "found.row.firstReading",
                    ),
                  })
                : t(`found.reasons.${reason}`)}
            </li>
          ))}
        </ul>
      ) : null}
      {!decided && !mayConfirm(field) ? (
        <p className="fs-14 text-muted-foreground">
          {t(review.mustBeTyped ? "found.row.mustType" : "found.row.noValue")}
        </p>
      ) : null}
    </>
  );
}
