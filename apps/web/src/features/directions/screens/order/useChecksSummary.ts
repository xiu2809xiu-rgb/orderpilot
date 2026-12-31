import type { CheckResult } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { checkKind, differenceTone, type DifferenceTone } from "./checkKind";

/**
 * What the count beside the Checks tab says besides its figure, as a colour and
 * in words, for hover and for a screen reader, so an amber or red "6" is never
 * read as "6 failed". The colour is that of the loudest check that somebody has
 * to look at: one that found a difference, or one whose document is overdue.
 * One that waits for a document still in time has found nothing, so it is only
 * said in the words.
 */
export function useChecksSummary(checks: readonly CheckResult[]): {
  tone: DifferenceTone | null;
  words: string;
} {
  const { t } = useTranslation("directions-orders");
  const total = t("order.tabs.checksTotal", { count: checks.length });
  if (checks.length === 0) return { tone: null, words: total };
  const by = (outcome: CheckResult["outcome"]) =>
    checks.filter((check) => check.outcome === outcome);
  const differing = by("fail");
  const waiting = by("pending");
  const overdue = by("overdue");
  const words = [
    total,
    differing.length === 0
      ? t("order.tabs.checksNone")
      : t("order.tabs.checksFound", { count: differing.length }),
    waiting.length > 0 &&
      t("order.tabs.checksWaiting", { count: waiting.length }),
    overdue.length > 0 &&
      t("order.tabs.checksOverdue", { count: overdue.length }),
  ];
  return {
    tone: differenceTone([...differing, ...overdue].map(checkKind)),
    words: words.filter(Boolean).join(", "),
  };
}
