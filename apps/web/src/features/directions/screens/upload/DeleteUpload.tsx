import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DocumentStatus } from "@orderpilot/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  documentsRemove,
  getDocumentsListQueryKey,
  getDocumentsReadQueryKey,
} from "@/lib/api/generated/endpoints/documents/documents";
import { ApiError } from "@/lib/api/errors";
import { useSessionStore } from "@/stores/session";
import { DeleteUploadDialog } from "./DeleteUploadDialog";
import { isStillWorking } from "./useDocumentReading";

/** Gone already (a retention sweep, another tab): the upload is not there, which is what was asked. */
const isGone = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

/**
 * Deletes the person's own upload (ADR 0090), for a role that holds
 * documents.delete (a hint: the server decides again). A confirmed document is
 * not deleted straight away: it says to reopen it first, because the checks
 * rest on a confirmed one. Everything else asks first, in a dialog whose focus
 * starts on Cancel, and says what is removed and what is not.
 */
export function DeleteUpload({
  documentId,
  status,
  onDeleted,
}: {
  documentId: string;
  status: DocumentStatus;
  /** Called once the upload is gone, so the page can leave it. */
  onDeleted: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const allowed = useSessionStore(
    (state) => state.session?.permissions.includes("documents.delete") ?? false,
  );
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState(false);
  // The Documents page lists this upload too. A page that opens with cached
  // rows draws them before it asks again, so the list's pages go with the
  // document's own read: the key is a prefix of every list page and of no
  // per-document key.
  const forget = () => {
    client.removeQueries({ queryKey: getDocumentsReadQueryKey(documentId) });
    client.removeQueries({ queryKey: getDocumentsListQueryKey() });
  };
  const remove = useMutation({
    mutationFn: () => documentsRemove(documentId),
    onSuccess: () => {
      setOpen(false);
      forget();
      onDeleted();
    },
    onError: (error) => {
      if (!isGone(error)) {
        setAgain(true);
        return;
      }
      setOpen(false);
      forget();
      onDeleted();
    },
  });
  if (!allowed) return null;
  if (status === "CONFIRMED") {
    return (
      <p className="fs-14 text-muted-foreground">
        {t("delete.confirmedFirst")}
      </p>
    );
  }
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          remove.reset();
          setAgain(false);
          setOpen(true);
        }}
        className="pointer-coarse:h-11"
      >
        <Trash2 aria-hidden="true" />
        {t("delete.button")}
      </Button>
      <DeleteUploadDialog
        open={open}
        working={isStillWorking(status)}
        pending={remove.isPending}
        again={again}
        error={remove.isError && !isGone(remove.error) ? remove.error : null}
        onCancel={() => {
          setOpen(false);
        }}
        onDelete={() => {
          remove.mutate();
        }}
      />
    </div>
  );
}
