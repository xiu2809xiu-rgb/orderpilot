import type { OrderStep } from "@orderpilot/shared";
import { Circle, CircleCheck, CircleDot, CircleSlash } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/components/common";
import { cn } from "@/lib/utils";
import { formatDate } from "./format";

const ICONS = {
  done: CircleCheck,
  current: CircleDot,
  upcoming: Circle,
  skipped: CircleSlash,
} as const;

/**
 * The steps an order passes through, in order, with where it is now. On a
 * cancelled order the steps it never reached read as cancelled, not as unneeded.
 */
export function StepList({
  steps,
  cancelled = false,
}: {
  steps: readonly OrderStep[];
  cancelled?: boolean;
}) {
  const { t } = useTranslation(["workflows", "common"]);
  return (
    <ol className="space-y-1">
      {steps.map((step) => {
        const Icon = ICONS[step.state];
        return (
          <li
            key={step.key}
            aria-current={step.state === "current" ? "step" : undefined}
            className="flex items-start gap-3 rounded-xl border border-transparent p-s2 data-[current=true]:border-ring data-[current=true]:bg-(--dx-current-bg)"
            data-current={step.state === "current"}
          >
            <Icon
              className={cn(
                "mt-0.5 size-5 shrink-0",
                step.state === "current" || step.state === "done"
                  ? "text-primary"
                  : "text-muted-foreground",
              )}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t(`steps.${step.key}`)}</span>
                <StatusBadge
                  tone={
                    step.overdue
                      ? "danger"
                      : step.state === "done"
                        ? "success"
                        : step.state === "current"
                          ? "info"
                          : "neutral"
                  }
                >
                  {step.overdue
                    ? t("task.overdue")
                    : cancelled && step.state === "skipped"
                      ? t("order.stepState.cancelled")
                      : t(`order.stepState.${step.state}`)}
                </StatusBadge>
                {step.optional ? (
                  <span className="text-xs text-muted-foreground">
                    {t("order.optional")}
                  </span>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                {t("order.owner", {
                  role: t(`roles.${step.ownerRole}`, { ns: "common" }),
                })}
                {/* A stored order's steps have no due time until a task sets one. */}
                {step.state === "skipped" ||
                (!step.completedAt && !step.dueAt) ? null : (
                  <>
                    {" · "}
                    {step.completedAt
                      ? t("order.doneOn", {
                          date: formatDate(step.completedAt),
                        })
                      : t("task.dueOn", { date: formatDate(step.dueAt ?? "") })}
                  </>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
