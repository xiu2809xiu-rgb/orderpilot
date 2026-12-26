import type { DraftKind, DraftMode } from "@orderpilot/shared";
import {
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";
import { draftsCreate } from "@/lib/api/generated/endpoints/drafts/drafts";
import { useSessionStore } from "@/stores/session";
import { NOW } from "./useDraftActions";
import { useReload } from "./useReload";

export interface Choice {
  kind: DraftKind;
  mode: DraftMode;
}

const isChoice = (value: unknown): value is Choice =>
  typeof value === "object" &&
  value !== null &&
  "kind" in value &&
  "mode" in value;

/**
 * Starting a message. The attempts are read from the mutation cache and not
 * from this component, so a person who leaves the tab while the AI writes
 * still finds the wait, or the reason it failed, on coming back.
 */
export function useCreateDraft(orderNo: string) {
  const client = useQueryClient();
  const reload = useReload();
  // Per person: nothing one person was shown stays for the next one.
  const userId = useSessionStore((state) => state.session?.user.id);
  const mutationKey = ["drafts", "create", orderNo, userId];
  const create = useMutation({
    mutationKey,
    networkMode: NOW,
    mutationFn: ({ kind, mode }: Choice) =>
      draftsCreate({ kind, mode, subjectType: "ORDER", subjectNo: orderNo }),
    // Also after a failure: a message can be stored although no answer came.
    onSettled: () => reload().catch(() => undefined),
  });
  const attempts = useMutationState({
    filters: { mutationKey },
    select: (mutation) => ({
      id: mutation.mutationId,
      status: mutation.state.status,
      choice: isChoice(mutation.state.variables)
        ? mutation.state.variables
        : null,
      error: mutation.state.error,
    }),
  });
  const dismiss = (id: number) => {
    const cache = client.getMutationCache();
    const found = cache.getAll().find((one) => one.mutationId === id);
    if (found) cache.remove(found);
  };
  return { create, attempts, dismiss };
}
