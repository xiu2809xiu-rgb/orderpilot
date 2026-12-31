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
 * A press made offline fails at once. Left to wait, it would leave by itself
 * when the network came back, with nothing on the screen.
 */
export const NOW = "always" as const;

/**
 * The three changes to a draft. Each one carries the version the person saw,
 * and after each the order's list is read again. A read that fails here is not
 * the action's failure: the change is made, and the list says for itself.
 * `finishTask` finishes the task that sending this message does, and reads
 * everything again itself.
 */
export function useDraftActions(finishTask: (() => Promise<boolean>) | null) {
  const { t } = useTranslation("drafts");
  const reload = useReload();
  const after = (words: string) => async () => {
    await reload().catch(() => undefined);
    toast.done(words);
  };
  const send = useMutation({
    networkMode: NOW,
    mutationFn: (seen: Draft) => draftsSend(seen.id, { version: seen.version }),
    onSuccess: async () => {
      if (!finishTask) {
        await after(t("toast.sent"))();
        return;
      }
      const finished = await finishTask();
      toast.done(
        t("toast.sent"),
        finished ? { description: t("toast.asked") } : undefined,
      );
    },
  });
  const save = useMutation({
    networkMode: NOW,
    mutationFn: ({ id, ...change }: DraftUpdate & { id: string }) =>
      draftsUpdate(id, change),
    onSuccess: after(t("toast.saved")),
  });
  const discard = useMutation({
    networkMode: NOW,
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
