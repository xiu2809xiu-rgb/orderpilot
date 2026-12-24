import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import type { SeedRefusal } from "./seedRefusal";
import { documentPath } from "./seededOrderValues";

/** The refusals with a next step to name; the others are on their field or the form's error. */
const NEXT_STEP: ReadonlySet<string> = new Set([
  "order_made",
  "file_ordered",
  "stale",
  "not_confirmed",
  "document_gone",
]);

const BOX =
  "flex flex-wrap items-start gap-s2 rounded-md border px-s2 py-s2 text-sm";

/**
 * What a save refused for the document, with the way on: the order that already
 * came from it, the document to confirm again, or a fresh read of the PO. The
 * form's own error above says what was refused; the sentences are the locale's
 * and the server's code is never shown.
 */
export function PoRefusalNotice({
  refusal,
  documentId,
  canOpen,
  onReload,
}: {
  refusal: SeedRefusal;
  documentId: string;
  /** False where the document page is not open to this session. */
  canOpen: boolean;
  onReload: () => void;
}) {
  const { t } = useTranslation("orders");
  const { code, orderNo } = refusal;
  if (!NEXT_STEP.has(code)) return null;
  let action: React.ReactNode = null;
  if ((code === "order_made" || code === "file_ordered") && orderNo) {
    action = (
      <Button
        asChild
        variant="outline"
        size="sm"
        className="pointer-coarse:h-11"
      >
        <Link to={`/orders/${orderNo}`}>
          {t("fromPo.refusal.openOrder", { orderNo })}
        </Link>
      </Button>
    );
  } else if (code === "stale") {
    action = (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="pointer-coarse:h-11"
        onClick={onReload}
      >
        {t("fromPo.refusal.reload")}
      </Button>
    );
  } else if (code === "not_confirmed" && canOpen) {
    action = (
      <Button
        asChild
        variant="outline"
        size="sm"
        className="pointer-coarse:h-11"
      >
        <Link to={documentPath(documentId)}>{t("fromPo.openDocument")}</Link>
      </Button>
    );
  } else if (code === "document_gone") {
    action = (
      <Button
        asChild
        variant="outline"
        size="sm"
        className="pointer-coarse:h-11"
      >
        <Link to="/documents">{t("fromPo.refusal.toDocuments")}</Link>
      </Button>
    );
  }
  return (
    // An alert, not a status: the box is inserted with its words already in it,
    // and a polite region added that way is often never read out.
    <div role="alert" className={BOX}>
      <CircleAlert
        className="mt-0.5 size-4 shrink-0 text-destructive"
        aria-hidden="true"
      />
      {/* The form's error above says what was refused; this says what to do. */}
      <p className="measure min-w-0 flex-1 basis-48">
        {t(`fromPo.next.${code}`)}
      </p>
      {action}
    </div>
  );
}
