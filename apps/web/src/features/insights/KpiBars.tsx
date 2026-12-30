import { useTranslation } from "react-i18next";
import type { Kpi } from "@orderpilot/shared";
import { KpiTargetStatus } from "./KpiTargetStatus";
import { KpiSparkline } from "./KpiSparkline";

/**
 * One small chart for each measure, because each has its own unit and a
 * shared axis would mislead. Two bars from zero: by hand (outlined) and with
 * OrderPilot (solid), so the two read apart without colour. Each bar carries
 * its value as text, and the figure has a text label for screen readers. Under
 * them the last twelve weeks as a line, which stood on Home before.
 * The table view is the full alternative of the bars. This is its own chunk
 * (lazy-loaded), and the only one that brings the chart library.
 */
export default function KpiBars({ measures }: { measures: readonly Kpi[] }) {
  const { t } = useTranslation("insights");
  return (
    <ul className="grid gap-s3 md:grid-cols-2 xl:grid-cols-3">
      {measures.map((kpi) => {
        const max = Math.max(kpi.manual, kpi.withOrderPilot, 1);
        const rows = [
          {
            key: "manual",
            label: t("kpi.manual"),
            value: kpi.manual,
            className: "border border-muted-foreground bg-secondary",
          },
          {
            key: "withOrderPilot",
            label: t("kpi.withOrderPilot"),
            value: kpi.withOrderPilot,
            className: "border border-primary bg-primary",
          },
        ];
        return (
          <li key={kpi.id}>
            <figure className="space-y-s1">
              <figcaption className="text-sm">
                <span className="font-medium">{kpi.label}</span>{" "}
                <span className="text-muted-foreground">({kpi.unit})</span>
              </figcaption>
              <p className="fs-14 text-muted-foreground">
                {t("kpi.target")}:{" "}
                {kpi.target === undefined
                  ? t("kpi.notSet")
                  : `${String(kpi.target)} ${kpi.unit}`}
                {" · "}
                <KpiTargetStatus kpi={kpi} />
              </p>
              <div
                role="img"
                aria-label={t("kpi.chartLabel", {
                  label: kpi.label,
                  manual: kpi.manual,
                  withOrderPilot: kpi.withOrderPilot,
                  unit: kpi.unit,
                })}
                className="space-y-[2px]"
              >
                {rows.map((row) => (
                  <div key={row.key} className="flex items-center gap-2">
                    <span className="w-28 shrink-0 text-xs text-muted-foreground">
                      {row.label}
                    </span>
                    <div className="flex flex-1 items-center gap-2">
                      <div
                        title={`${row.label}: ${String(row.value)} ${kpi.unit}`}
                        className={`h-5 rounded-r-[4px] ${row.className}`}
                        style={{
                          width: `${String((row.value / max) * 100)}%`,
                          minWidth: 2,
                        }}
                      />
                      <span className="text-sm font-medium tabular-nums">
                        {row.value}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              {kpi.weekly?.length ? (
                <div className="flex items-center gap-2">
                  <span className="w-28 shrink-0 text-xs text-muted-foreground">
                    {t("trend.title")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <KpiSparkline kpi={kpi} unit={kpi.unit} />
                  </div>
                </div>
              ) : null}
            </figure>
          </li>
        );
      })}
    </ul>
  );
}
