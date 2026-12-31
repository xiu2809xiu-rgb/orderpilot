import { useTranslation } from "react-i18next";
import type { Kpi } from "@orderpilot/shared";

type TargetAssessment = "met" | "missed" | null;

function assessTarget(kpi: Kpi): TargetAssessment {
  if (kpi.target === undefined) return null;
  const missed = kpi.lowerIsBetter
    ? kpi.withOrderPilot > kpi.target
    : kpi.withOrderPilot < kpi.target;
  return missed ? "missed" : "met";
}

export function KpiTargetStatus({ kpi }: { kpi: Kpi }) {
  const { t } = useTranslation("insights");
  const assessment = assessTarget(kpi);
  return (
    <span>
      {assessment === null
        ? t("kpi.targetNotSet")
        : t(`kpi.targetStatus.${assessment}`)}
    </span>
  );
}
