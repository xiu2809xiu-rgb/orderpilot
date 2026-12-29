import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { DeleteUpload } from "./DeleteUpload";
import { isStillWorking } from "./useDocumentReading";
import type { Sending } from "./useDocumentUpload";

/**
 * What a person can do with the document of the card. A file on its way can be
 * stopped until all of it has left: from then on the server stores it, and once
 * it has, Delete upload stands in the same place. The row keeps its height in
 * between, so that nothing under the bar moves. Under a document whose fields
 * are on their way it waits for them, because they push it down (`.dx-late`,
 * styles/motion.css).
 */
export function ReadingActions({
  sending,
  document,
  mayLeave,
  onCancel,
  onAgain,
}: {
  sending: Sending | null;
  document: DocumentsRead200Data | undefined;
  /** The reading takes long, and goes on without the person. */
  mayLeave: boolean;
  onCancel: () => void;
  onAgain: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <div className="dx-late flex min-h-9 flex-wrap items-center gap-3 pointer-coarse:min-h-11">
      {document && !isStillWorking(document.status) ? (
        <Button
          type="button"
          variant="outline"
          onClick={onAgain}
          className="pointer-coarse:h-11"
        >
          {t("readText.again")}
        </Button>
      ) : null}
      {document ? (
        <DeleteUpload
          documentId={document.id}
          status={document.status}
          onDeleted={onAgain}
        />
      ) : null}
      {sending && sending.sent < sending.size ? (
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          className="pointer-coarse:h-11"
        >
          <X aria-hidden="true" />
          {t("wait.cancel")}
        </Button>
      ) : null}
      {mayLeave ? (
        <p className="fs-14 text-muted-foreground">{t("wait.leave")}</p>
      ) : null}
    </div>
  );
}
