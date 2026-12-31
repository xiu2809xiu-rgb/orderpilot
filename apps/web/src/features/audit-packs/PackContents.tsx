import type { AuditPackContents } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Fold } from "@/components/parts/Fold";

/** "256 papers, 115 orders", or what stands in its place when no paper has a file. */
function headlineOf(
  { scope, orders, files }: AuditPackContents,
  t: TFunction<"audit-packs">,
): string {
  if (files === 0) return t("contents.indexOnly");
  const papers = t("contents.papers", { count: files });
  if (scope.kind === "order" || orders === 0) return papers;
  return t("contents.both", {
    papers,
    orders: t("contents.orders", { count: orders }),
  });
}

/** What the pack would hold: how much, large, and behind one line what it can only name. */
export function PackContents({ contents }: { contents: AuditPackContents }) {
  const { t } = useTranslation("audit-packs");
  const { scope, title, leftOut, state } = contents;
  if (state !== "ready") {
    return (
      <div className="fs-14 flex flex-col gap-1">
        <p role="status">
          {state === "empty"
            ? t(`empty.${scope.kind}`, { title })
            : t("tooLarge")}
        </p>
        {state === "empty" && scope.kind === "vendor" ? (
          <p className="text-muted-foreground">{t("empty.vendorNote")}</p>
        ) : null}
      </div>
    );
  }
  const without = leftOut.reduce((sum, { papers }) => sum + papers, 0);
  return (
    <div className="flex flex-col gap-1">
      <p role="status" className="fs-20 font-semibold text-foreground">
        {headlineOf(contents, t)}
      </p>
      {without === 0 ? null : (
        <Fold summary={t("contents.withoutFile", { count: without })}>
          <dl className="fs-14 mt-1 flex flex-col gap-1 pl-4">
            {leftOut.map(({ why, papers }) => (
              <div key={why} className="flex items-baseline gap-s2">
                <dt className="min-w-0 flex-1">{t(`why.${why}`)}</dt>
                <dd className="numeral">{papers.toLocaleString("en")}</dd>
              </div>
            ))}
          </dl>
        </Fold>
      )}
    </div>
  );
}
