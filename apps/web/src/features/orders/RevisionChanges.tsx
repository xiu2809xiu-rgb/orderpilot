import type { PoVersionDifferences } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { PoDifferences } from "@/features/directions/screens/order/versions/PoDifferences";
import type { ExistingOrder } from "./useExistingOrder";
import { KeepHeader } from "./KeepHeader";
import { headerDiffers } from "./revisionRun";

/**
 * What a revised PO would change, for its panel: the PO version that came in
 * between, the differences with what they leave out, and where confirming takes
 * the order, which a refused confirmation did not.
 */
export function RevisionChanges({
  data,
  existing,
  revises,
  describesAnew,
  busy,
  failed,
  onKeepHeader,
}: {
  data: PoVersionDifferences;
  existing: ExistingOrder | null;
  /** The PO version that the person came to revise; null under a repeated PO number. */
  revises: number | null;
  /** The PO also changes a description, which the differences do not show. */
  describesAnew: boolean;
  /** A confirmation is under way. */
  busy: boolean;
  /** The last confirmation did not work. */
  failed: boolean;
  onKeepHeader: () => void;
}) {
  const { t } = useTranslation("orders");
  const asked = revises !== null;
  const current = data.fromPoVersionNo;
  return (
    <>
      <p className="max-w-[70ch] text-sm">
        {revises !== null && current > revises
          ? `${t("form.revision.movedOn", { current })} `
          : null}
        {t(asked ? "form.revision.introAsked" : "form.revision.intro", {
          current,
        })}
      </p>
      {!asked && headerDiffers(data) ? (
        <KeepHeader busy={busy} onKeep={onKeepHeader} />
      ) : null}
      <PoDifferences
        differences={data}
        currency={existing?.currency ?? "USD"}
        compact
        liveCounts={false}
      />
      {describesAnew ? (
        <p className="max-w-[70ch] text-sm">
          {t("form.revision.descriptions")}
        </p>
      ) : null}
      {!data.total.masked && Number(data.total.to) === 0 ? (
        <p className="text-sm font-medium text-destructive">
          {t("form.revision.zeroTotal")}
        </p>
      ) : null}
      {failed ? null : (
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          {t(
            existing?.stage
              ? "form.revision.backToStock"
              : "form.revision.consequence",
            { current },
          )}
        </p>
      )}
    </>
  );
}
