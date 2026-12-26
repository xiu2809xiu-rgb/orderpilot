import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "@/components/common";
import { ApiError } from "@/lib/api/errors";
import {
  getUsersListQueryKey,
  usersResetTwoStep,
} from "@/lib/api/generated/endpoints/users/users";
import type { UsersList200DataItem } from "@/lib/api/generated/model";

/**
 * Resetting another person's two-step (#388), with the toast that says how it
 * went. There is no Undo: only the person can turn two-step on again. A refusal
 * says the server's own words and its trace ID, as a refused Disable does, and
 * the tab draws an access refusal above the table too.
 */
export function useTwoStepReset() {
  const { t } = useTranslation("governance");
  const queryClient = useQueryClient();
  const reset = useMutation({
    mutationFn: (id: string) => usersResetTwoStep(id),
    // Read the list again either way: the server's answer is what the row shows.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: getUsersListQueryKey() }),
  });

  function resetFor(user: UsersList200DataItem, onSettled: () => void) {
    if (reset.isPending) return;
    const name = user.displayName;
    reset.mutate(user.id, {
      onSuccess: ({ data }) => {
        toast.done(
          data.wasOn
            ? t("users.reset.done", { name, count: data.sessionsEnded })
            : t("users.reset.nothing", { name }),
        );
      },
      onError: (error) => {
        toast.failed(
          t("users.reset.failed"),
          error instanceof ApiError
            ? {
                description: t("users.toast.reason", {
                  reason: error.message,
                  traceId: error.traceId,
                }),
              }
            : {},
        );
      },
      onSettled,
    });
  }

  return { reset, resetFor };
}
