import { useTranslation } from "react-i18next";
import type { Kpi } from "@orderpilot/shared";
import { GradientText } from "@/components/kit/GradientText";
import { SpotlightCard } from "@/components/kit/SpotlightCard";
import { KpiTargetStatus } from "./KpiTargetStatus";

/**
 * One tile for each measure: the label, then the figure in gradient type. The
 * two figures stay side by side and the draft definition under them, since this
 * page is where a person reads what each measure means.
 */
export function KpiTiles({ measures }: { measures: readonly Kpi[] }) {
  const { t } = useTranslation("insights");
  return (
    <ul className="dx-grid-gap grid sm:grid-cols-2 xl:grid-cols-3">
      {measures.map((kpi) => (
        <li key={kpi.id}>
          <SpotlightCard
            intensity={0.1}
            className="dx-card flex h-full flex-col gap-4 p-6"
          >
            <div>
              <h2 className="fs-14 font-semibold text-foreground">
                {kpi.label}
              </h2>
              <p className="dx-meta">{kpi.unit}</p>
            </div>
            <dl className="grid grid-cols-2 gap-s2">
              <div>
                <dt className="dx-meta">{t("kpi.manual")}</dt>
                <dd className="fs-28 font-normal tabular-nums text-muted-foreground">
                  {kpi.manual}
                </dd>
              </div>
              <div>
                <dt className="dx-meta">{t("kpi.withOrderPilot")}</dt>
                <dd className="numeral fs-28">
                  <GradientText>{kpi.withOrderPilot}</GradientText>
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="dx-meta">{t("kpi.target")}</dt>
                <dd className="fs-14 tabular-nums text-foreground">
                  {kpi.target === undefined
                    ? t("kpi.notSet")
                    : `${String(kpi.target)} ${kpi.unit}`}
                </dd>
              </div>
            </dl>
            <p className="fs-14 text-muted-foreground">
              <KpiTargetStatus kpi={kpi} />
            </p>
            <p className="fs-14 text-muted-foreground">
              <span className="font-medium">{t("kpi.definition")}:</span>{" "}
              {kpi.definition}
            </p>
          </SpotlightCard>
        </li>
      ))}
    </ul>
  );
}
