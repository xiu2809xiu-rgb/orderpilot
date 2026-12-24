import { CircleAlert, FileCheck, FileX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useUploadEntry } from "@/app/shell/demoParts";
import { EmptyState, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import type { OrderSeed } from "./seededOrderValues";
import { documentPath } from "./seededOrderValues";
import type { SeedRefusal } from "./seedRefusal";

const LINK = "pointer-coarse:h-11";

/**
 * A PO that cannot start an order: it already has one, it is not confirmed, it
 * is not a customer PO, or the seed says something stops it (a currency other
 * than USD, a missing PO number). Each says why in words and leads to the one
 * place that helps. Nothing here has a form, so nothing can be saved.
 */
export function SeededOrderRefusal({
  documentId,
  refusal,
  blocked,
}: {
  documentId: string;
  refusal: SeedRefusal | null;
  /** A seed that came back with problems that stop the order. */
  blocked: OrderSeed | null;
}) {
  const { t } = useTranslation("orders");
  // The document page is a demo part: where it is not open there is no way back to offer.
  const canOpen = useUploadEntry();
  const back = canOpen ? (
    <Button asChild variant="outline" className={LINK}>
      <Link to={documentPath(documentId)}>{t("fromPo.openDocument")}</Link>
    </Button>
  ) : undefined;
  let body: React.ReactNode;
  if (refusal?.code === "order_made" && refusal.orderNo) {
    body = (
      <EmptyState
        icon={FileCheck}
        title={t("fromPo.states.orderMade")}
        description={t("fromPo.states.orderMadeBody")}
        action={
          <Button asChild variant="outline" className={LINK}>
            <Link to={`/orders/${refusal.orderNo}`}>
              {t("fromPo.refusal.openOrder", { orderNo: refusal.orderNo })}
            </Link>
          </Button>
        }
      />
    );
  } else if (refusal) {
    body = (
      <EmptyState
        icon={FileX}
        title={t("fromPo.states.refused")}
        description={t(`fromPo.refusal.${refusal.code}`)}
        action={back}
      />
    );
  } else if (blocked) {
    body = (
      <div className="space-y-s2">
        <div role="alert" className="flex items-start gap-s2 text-sm">
          <CircleAlert
            className="mt-0.5 size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-medium">{t("fromPo.states.blocked")}</p>
            <ul className="list-disc pl-4">
              {blocked.problems.map((problem) => (
                <li key={problem}>
                  {t(`fromPo.problems.document.${problem}`)}
                </li>
              ))}
            </ul>
          </div>
        </div>
        {back ?? null}
      </div>
    );
  }
  return (
    <div className="df-sheet dx-sheet dx-page">
      <PageHeader title={t("form.newTitle")} />
      {body}
    </div>
  );
}
