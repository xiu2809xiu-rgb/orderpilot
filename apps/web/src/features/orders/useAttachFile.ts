import type { DocumentUpload, OrderAttachRefusal } from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@/components/common";
import { ordersAttach } from "@/lib/api/generated/endpoints/orders/orders";
import { useDocumentUpload } from "@/features/directions/screens/upload/useDocumentUpload";
import { attachRefusalOf } from "./attachmentModel";

/** Where the attach step has got to, after the file was stored. */
export type AttachState =
  | { phase: "idle" }
  | { phase: "attaching" }
  | { phase: "refused"; code: OrderAttachRefusal; error: unknown }
  | { phase: "failed"; error: unknown };

/**
 * The two requests of an attach, as one action for the person (#656): the
 * file goes through the upload route with all its rules, then the document is
 * linked to the order. A file that was stored but not linked is kept, so
 * Try again repeats only the link and the file is never uploaded twice.
 */
export function useAttachFile(orderNo: string, onDone: () => void) {
  const { t } = useTranslation("orders");
  const queryClient = useQueryClient();
  const sender = useDocumentUpload();
  const [attach, setAttach] = useState<AttachState>({ phase: "idle" });
  const stored = useRef<{ file: File; document: DocumentUpload } | null>(null);
  const busy = useRef(false);

  const run = useCallback(
    async (file: File, synthetic: boolean) => {
      if (busy.current) return;
      busy.current = true;
      try {
        let kept = stored.current;
        if (kept?.file !== file) {
          const document = await sender.send(file, synthetic);
          if (document === null) return;
          kept = { file, document };
          stored.current = kept;
        }
        setAttach({ phase: "attaching" });
        try {
          await ordersAttach(orderNo, { documentId: kept.document.id });
        } catch (error) {
          const code = attachRefusalOf(error);
          setAttach(
            code
              ? { phase: "refused", code, error }
              : { phase: "failed", error },
          );
          return;
        }
        stored.current = null;
        await queryClient.invalidateQueries();
        toast.done(t("attachments.toast", { orderNo }));
        onDone();
      } finally {
        busy.current = false;
      }
    },
    [onDone, orderNo, queryClient, sender, t],
  );

  /** A new file starts again: the old answer and the old stored file are no longer about it. */
  const forget = useCallback(() => {
    stored.current = null;
    setAttach({ phase: "idle" });
    sender.reset();
  }, [sender]);

  return { upload: sender.state, attach, run, forget, uploaded: stored };
}
