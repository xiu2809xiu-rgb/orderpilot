import type { AuditPackContents } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { Fold } from "@/components/parts/Fold";

/** The papers that the index only names, behind one line: each reason with its count. */
export function WithoutFile({
  files,
  leftOut,
}: Pick<AuditPackContents, "files" | "leftOut">) {
  const { t } = useTranslation("audit-packs");
  const count = leftOut.reduce((sum, { papers }) => sum + papers, 0);
  if (count === 0) return null;
  return (
    <Fold
      summary={
        files === 0
          ? t("contents.allWithoutFile", { count })
          : t("contents.withoutFile", { count })
      }
    >
      <dl className="fs-14 mt-1 flex flex-col gap-1 pl-4">
        {leftOut.map(({ why, papers }) => (
          <div key={why} className="flex items-baseline gap-s2">
            <dt className="min-w-0 flex-1">{t(`why.${why}`)}</dt>
            <dd className="numeral">{papers.toLocaleString("en")}</dd>
          </div>
        ))}
      </dl>
    </Fold>
  );
}
