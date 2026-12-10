import type { CheckResult } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { checkKind, differenceTone, type DifferenceTone } from "./checkKind";

/**
 * What the count beside the Checks tab says besides its figure: the tone of
 * the checks that did not pass (amber when each is a warning, red when one is
 * a failure, none when all passed) and the same in words, for hover and for a
 * screen reader, so an amber or red "6" is never read as "6 failed".
 */
export function useChecksSummary(checks: readonly CheckResult[]): {
  tone: DifferenceTone | null;
  words: string;
} {
  const { t } = useTranslation("directions-orders");
  const differing = checks.filter((check) => check.outcome !== "pass");
  const total = t("order.tabs.checksTotal", { count: checks.length });
  if (checks.length === 0) return { tone: null, words: total };
  const found =
    differing.length === 0
      ? t("order.tabs.checksNone")
      : t("order.tabs.checksFound", { count: differing.length });
  return {
    tone: differenceTone(differing.map(checkKind)),
    words: t("order.tabs.checksWords", { total, found }),
  };
}
