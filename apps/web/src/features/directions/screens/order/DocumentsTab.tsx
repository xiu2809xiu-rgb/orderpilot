import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { UPLOAD_PATH, useUploadEntry } from "@/app/shell/demoParts";
import { DocumentItem } from "./DocumentItem";
import { type OrderDocumentRow } from "./documentsModel";
import { useAttachmentRows } from "./useAttachmentRows";
import { useSourceRow } from "./useSourceRow";

/**
 * The documents of the order, and the ones still to come, each with where it
 * stands. They are read from what the checks cite, so a document appears when
 * a check read it; the state is what those checks say, never a guess; the
 * workflow adds what it knows of each (its number, when it came or is due, and
 * whether a person has confirmed it) and, when it can be read, the papers the
 * order has not got yet. The customer's PO always leads. When the
 * tracker says a document of the order waits for a person to confirm it, an
 * alert says so above the list; it names the document only when the workflow's
 * list does. It does not lead to a review: only the sample orders have such a
 * document, and theirs were never uploaded, so there is no stored file whose
 * fields a person could confirm. A demo session is shown the labelled review on
 * a sample instead. An order made from a confirmed PO lists that PO first, in
 * place of the line that says no file is stored.
 */
export function DocumentsTab({
  documents,
  orderNo,
  externalDocumentNo,
  toConfirm,
  priceMask,
  typedHere,
}: {
  documents: readonly OrderDocumentRow[];
  orderNo: string;
  externalDocumentNo: string;
  toConfirm: boolean;
  /** Why the role's prices are masked, in words, or null when it may see them. */
  priceMask: string | null;
  /** The order was typed in here, so no file of it is stored. */
  typedHere: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const named = documents.some((row) => row.flow?.status === "to-confirm");
  const demo = useUploadEntry();
  const source = useSourceRow(orderNo);
  const attached = useAttachmentRows(orderNo);
  return (
    <div className="od-docs-wrap">
      {toConfirm ? (
        <Alert variant="info">
          <AlertTitle>{t("documents.confirmTitle")}</AlertTitle>
          <AlertDescription>
            {t(named ? "documents.confirmBodyNamed" : "documents.confirmBody")}
          </AlertDescription>
          {demo ? (
            <AlertAction>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="pointer-coarse:h-11"
              >
                <Link to={UPLOAD_PATH}>{t("action.reviewSample")}</Link>
              </Button>
            </AlertAction>
          ) : null}
        </Alert>
      ) : null}
      {source}
      {attached}
      {typedHere ? (
        source ? null : (
          <p className="fs-14 max-w-prose text-muted-foreground">
            {t("documents.typedHere")}
          </p>
        )
      ) : (
        <ul className="od-docs">
          {documents.map((document) => (
            <DocumentItem
              key={document.id}
              document={document}
              orderNo={orderNo}
              externalDocumentNo={externalDocumentNo}
              priceMask={priceMask}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
