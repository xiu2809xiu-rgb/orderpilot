import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { AlertAction, AlertDescription } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { hasPermission, useSessionStore } from "@/stores/session";

/**
 * What a confirmed document says about its order. With an order, the sentence
 * that names it, a link, and why Reopen is gone: the order was made from these
 * values, so they cannot change under it. Without one, Create order for a person
 * who may make orders, on a customer PO only. It is the view's one primary button.
 * The server decides again when the order is made.
 */
export function OrderFromDocument({
  documentId,
  orderNo,
  isCustomerPo,
}: {
  documentId: string;
  orderNo: string | null;
  isCustomerPo: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const mayCreate = hasPermission(
    useSessionStore((state) => state.session),
    "orders.create",
  );
  if (orderNo !== null) {
    return (
      <>
        <AlertDescription>
          {t("found.confirmedView.orderMade", { orderNo })}{" "}
          <Link
            to={`/orders/${orderNo}`}
            className="underline underline-offset-2"
          >
            {t("found.confirmedView.openOrder", { orderNo })}
          </Link>
        </AlertDescription>
        <AlertDescription>{t("found.confirmedView.noReopen")}</AlertDescription>
      </>
    );
  }
  return (
    <>
      <AlertDescription>{t("found.confirmedView.noOrder")}</AlertDescription>
      {mayCreate && isCustomerPo ? (
        <AlertAction className="flex-col items-start">
          <p className="fs-14 text-muted-foreground">
            {t("found.confirmedView.createOrderNote")}
          </p>
          <Button asChild size="sm" className="pointer-coarse:h-11">
            <Link to={`/orders/new?document=${encodeURIComponent(documentId)}`}>
              {t("found.confirmedView.createOrder")}
            </Link>
          </Button>
        </AlertAction>
      ) : null}
    </>
  );
}
