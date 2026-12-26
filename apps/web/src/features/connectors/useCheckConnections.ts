import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  connectorsCheck,
  getConnectorsListQueryKey,
} from "@/lib/api/generated/endpoints/connectors/connectors";

/**
 * Checks each listed connector and reloads the list. One check that fails
 * does not hide the others: its reason is kept by key, and the cards of the
 * rest show what they found.
 */
export function useCheckConnections() {
  const queryClient = useQueryClient();
  const [failures, setFailures] = useState<ReadonlyMap<string, unknown>>(
    new Map(),
  );
  const run = useMutation({
    mutationFn: async (keys: readonly string[]) => {
      const settled = await Promise.allSettled(
        keys.map((key) => connectorsCheck(key)),
      );
      const failed = new Map<string, unknown>();
      settled.forEach((result, index) => {
        const key = keys[index];
        if (result.status === "rejected" && key !== undefined) {
          failed.set(key, result.reason);
        }
      });
      return failed;
    },
    onSuccess: (failed) => {
      setFailures(failed);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: getConnectorsListQueryKey() }),
  });
  return {
    checking: run.isPending,
    failures,
    check: (keys: readonly string[]) => {
      if (!run.isPending) run.mutate(keys);
    },
  };
}
