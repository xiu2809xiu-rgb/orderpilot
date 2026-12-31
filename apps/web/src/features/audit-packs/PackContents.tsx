import type { AuditPackContents } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { WithoutFile } from "./WithoutFile";

/** "256 papers, 115 orders", or what stands in its place when there is nothing to count. */
function headlineOf(
  { scope, title, orders, files, state }: AuditPackContents,
  t: TFunction<"audit-packs">,
): string {
  if (state === "too_large") return t(`tooLarge.${scope.kind}`);
  if (state === "empty") return t(`empty.${scope.kind}`, { title });
  if (files === 0) return t("contents.indexOnly");
  const papers = t("contents.papers", { count: files });
  if (scope.kind === "order" || orders === 0) return papers;
  return t("contents.both", {
    papers,
    orders: t("contents.orders", { count: orders }),
  });
}

/** What the pack would hold: how much, large, and behind one line what it can only name. */
export function PackContents({
  contents,
}: {
  /** Undefined while the papers are being looked for. */
  contents: AuditPackContents | undefined;
}) {
  const { t } = useTranslation("audit-packs");
  const ready = contents?.state === "ready";
  return (
    <div className="flex flex-col gap-1">
      {/* The same line from the search to its answer: a screen reader says what changes in a line it knows. */}
      <p
        role="status"
        className={
          ready
            ? "fs-20 font-semibold text-foreground"
            : contents
              ? "fs-14"
              : "sr-only"
        }
      >
        {contents ? headlineOf(contents, t) : t("contents.looking")}
      </p>
      {contents ? null : (
        <>
          <Skeleton aria-hidden="true" className="h-7 w-56" />
          <Skeleton aria-hidden="true" className="h-5 w-40" />
        </>
      )}
      {ready ? <WithoutFile {...contents} /> : null}
      {contents?.state === "empty" && contents.scope.kind === "vendor" ? (
        <p className="fs-14 text-muted-foreground">{t("empty.vendorNote")}</p>
      ) : null}
    </div>
  );
}
