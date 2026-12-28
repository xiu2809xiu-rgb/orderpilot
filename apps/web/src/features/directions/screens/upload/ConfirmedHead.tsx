import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { ProgressButton } from "@/components/common/ProgressButton";
import { formatDayTime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import { OrderFromDocument } from "./OrderFromDocument";
import {
  CONFIRMED_HEADING_ID,
  REOPEN_DOCUMENT_ID,
  whileRunning,
  type Running,
} from "./reviewState";

/**
 * The top of a confirmed document: who confirmed it and when, the plain
 * sentence that no order has been made from it, and Reopen. The heading takes
 * focus when the person has just confirmed, and the list below is read-only
 * with its final values. Once an order is made from the document Reopen is gone
 * and the order is named. Reopen asks nothing: it takes the document back to
 * review with every decision kept, and the page says so.
 */
export function ConfirmedHead({
  documentId,
  orderNo,
  isCustomerPo,
  by,
  at,
  running,
  canReopen,
  refusal,
  onReopen,
}: {
  documentId: string;
  /** The order made from the document, or null. An order closes Reopen. */
  orderNo: string | null;
  isCustomerPo: boolean;
  by: string | null;
  at: string | null;
  running: Running;
  canReopen: boolean;
  refusal: React.ReactNode;
  onReopen: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const me = useSessionStore((state) => state.session?.user.id);
  return (
    <Alert variant="success">
      <AlertTitle>
        <h3
          id={CONFIRMED_HEADING_ID}
          tabIndex={-1}
          className="outline-none focus-visible:underline"
        >
          {t(
            by !== null && by === me
              ? "found.confirmedView.title"
              : "found.confirmedView.other",
          )}
        </h3>
      </AlertTitle>
      {at ? (
        <AlertDescription>
          {t("found.confirmedView.when", { time: formatDayTime(at) })}
        </AlertDescription>
      ) : null}
      <OrderFromDocument
        documentId={documentId}
        orderNo={orderNo}
        isCustomerPo={isCustomerPo}
      />
      {canReopen && orderNo === null ? (
        <AlertAction className="flex-col items-start">
          <p className="fs-14 text-muted-foreground">
            {t("found.confirmedView.reopenNote")}
          </p>
          <ProgressButton
            id={REOPEN_DOCUMENT_ID}
            type="button"
            variant="outline"
            size="sm"
            {...whileRunning(running, REOPEN_DOCUMENT_ID)}
            onClick={onReopen}
            className="pointer-coarse:h-11"
          >
            {t("found.confirmedView.reopen")}
          </ProgressButton>
          {refusal}
        </AlertAction>
      ) : null}
    </Alert>
  );
}
