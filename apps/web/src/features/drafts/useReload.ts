import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { getDraftsListQueryKey } from "@/lib/api/generated/endpoints/drafts/drafts";

/**
 * Reads the order's messages again. It rejects when the read fails, so a card
 * that must not be trusted until then keeps saying so.
 */
export function useReload(): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    () =>
      client.invalidateQueries(
        { queryKey: getDraftsListQueryKey() },
        { throwOnError: true },
      ),
    [client],
  );
}
