import { FilePen, Mail } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useOrderLinks } from "@/features/directions/screens/home/homeLinks";
import { useOrderAction } from "@/features/directions/screens/order/useOrderAction";
import { CancelOrderDialog } from "./CancelOrderDialog";

/**
 * What Support does about an order that the short-stock hold alone keeps: ask
 * the customer for a revised PO while that is still their task, enter it once
 * it has come, or cancel the order when the customer will not revise it.
 */
export function ShortStockActions({
  orderNo,
  onCancelled,
}: {
  orderNo: string;
  /** Support cancelled the order: this card goes, so the page takes focus. */
  onCancelled: () => void;
}) {
  const { t } = useTranslation("workflows");
  const links = useOrderLinks();
  const { task, isKnown } = useOrderAction(orderNo);
  const [cancelling, setCancelling] = useState(false);
  const asking = task?.kind === "REQUEST_PO_REVISION";
  const ask = asking ? links.revisedPo(orderNo) : null;
  const enter = isKnown && !asking ? links.enterRevisedPo(orderNo) : null;
  return (
    <>
      {ask ? (
        <Button asChild size="lg" className="min-h-11">
          <Link to={ask}>
            <Mail aria-hidden="true" />
            {t("stockCheck.ask")}
          </Link>
        </Button>
      ) : null}
      {enter ? (
        <Button asChild variant="outline" size="lg" className="min-h-11">
          <Link to={enter}>
            <FilePen aria-hidden="true" />
            {t("stockCheck.enter")}
          </Link>
        </Button>
      ) : null}
      <div className="space-y-s2">
        <p className="text-sm text-muted-foreground">{t("cancel.when")}</p>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="min-h-11"
          onClick={() => {
            setCancelling(true);
          }}
        >
          {t("cancel.start")}
        </Button>
        {cancelling ? (
          <CancelOrderDialog
            orderNo={orderNo}
            onOpenChange={setCancelling}
            onCancelled={onCancelled}
          />
        ) : null}
      </div>
    </>
  );
}
