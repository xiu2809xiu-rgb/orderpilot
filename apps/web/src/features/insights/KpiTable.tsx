import { useTranslation } from "react-i18next";
import type { Kpi } from "@orderpilot/shared";
import { ScrollRegion } from "@/components/common";
import { formatDay } from "@/lib/format";
import { KpiTargetStatus } from "./KpiTargetStatus";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/** The five measures as a table: the full alternative to the charts. */
export function KpiTable({ measures }: { measures: readonly Kpi[] }) {
  const { t } = useTranslation("insights");
  return (
    <ScrollRegion label={t("kpi.tableCaption")}>
      <Table>
        <caption className="sr-only">{t("kpi.tableCaption")}</caption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">{t("kpi.colMeasure")}</TableHead>
            <TableHead scope="col">{t("kpi.colUnit")}</TableHead>
            <TableHead scope="col" className="text-right">
              {t("kpi.manual")}
            </TableHead>
            <TableHead scope="col" className="text-right">
              {t("kpi.withOrderPilot")}
            </TableHead>
            <TableHead scope="col" className="text-right">
              {t("kpi.colTarget")}
            </TableHead>
            <TableHead scope="col">{t("kpi.colTargetStatus")}</TableHead>
            <TableHead scope="col">{t("trend.title")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {measures.map((kpi) => (
            <TableRow key={kpi.id}>
              <TableCell className="align-top font-medium">
                {kpi.label}
              </TableCell>
              <TableCell className="align-top">{kpi.unit}</TableCell>
              <TableCell className="align-top text-right tabular-nums">
                {kpi.manual}
              </TableCell>
              <TableCell className="align-top text-right tabular-nums">
                {kpi.withOrderPilot}
              </TableCell>
              <TableCell className="align-top whitespace-nowrap text-right tabular-nums">
                {kpi.target === undefined
                  ? t("kpi.notSet")
                  : `${String(kpi.target)} ${kpi.unit}`}
              </TableCell>
              <TableCell className="align-top">
                <KpiTargetStatus kpi={kpi} />
              </TableCell>
              <TableCell className="align-top">
                {kpi.weekly?.length ? (
                  <ol className="flex max-w-80 flex-wrap gap-x-3 gap-y-1">
                    {kpi.weekly.map((point) => (
                      <li
                        key={point.weekStart}
                        className="whitespace-nowrap tabular-nums"
                      >
                        {formatDay(point.weekStart)}: {point.value}
                      </li>
                    ))}
                  </ol>
                ) : (
                  t("trend.noData")
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollRegion>
  );
}
