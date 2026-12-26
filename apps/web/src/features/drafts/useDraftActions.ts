import type { Draft, DraftStatus, DraftUpdate } from "@orderpilot/shared";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "@/components/common/toast";
import {
  draftsDiscard,
  draftsRead,
  draftsSend,
  draftsUpdate,
} from "@/lib/api/generated/endpoints/drafts/drafts";
import { useReload } from "./useReload";

/**
 * The three changes to a draft. Each one carries the version the person saw,
 * and after each the order's list is read again. A read that fails here is not
 * the action's failure: the change is made, and the list says for itself.
 */
export function useDraftActions() {
  const { t } = useTranslation("drafts");
  const reload = useReload();
  const after = (words: string) => async () => {
    await reload().catch(() => undefined);
    toast.done(words);
  };
  const send = useMutation({
    mutationFn: (seen: Draft) => draftsSend(seen.id, { version: seen.version }),
    onSuccess: after(t("toast.sent")),
  });
  const save = useMutation({
    mutationFn: ({ id, ...change }: DraftUpdate & { id: string }) =>
      draftsUpdate(id, change),
    onSuccess: after(t("toast.saved")),
  });
  const discard = useMutation({
    mutationFn: ({ seen, reason }: { seen: Draft; reason: string }) =>
      draftsDiscard(seen.id, {
        version: seen.version,
        ...(reason === "" ? {} : { reason }),
      }),
    onSuccess: after(t("toast.discarded")),
  });
  return { send, save, discard };
}

export async function statusOfDraft(id: string): Promise<DraftStatus> {
  return (await draftsRead(id)).data.status;
}
