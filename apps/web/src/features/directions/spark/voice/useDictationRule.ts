import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { sparkDictation } from "@/lib/api/generated/endpoints/spark/spark";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";

const ruleKey = (person: string | undefined) =>
  ["spark", "dictation", person] as const;

/**
 * Whether the browser's own speech service may be offered. The server only
 * advises (the browser could ignore it), and anything but a plain true is a
 * no: loading, a failure or an answer that is not true. It is asked again on
 * every press, so a stale yes is never acted on.
 */
export function useDictationRule() {
  const person = useSessionStore((state) => state.session?.user.id);
  const query = useQuery(
    {
      queryKey: ruleKey(person),
      queryFn: ({ signal }) => sparkDictation(signal),
      staleTime: 0,
      retry: false,
    },
    queryClient,
  );
  const recheck = useCallback(async (): Promise<boolean> => {
    try {
      const answer = await queryClient.query({
        queryKey: ruleKey(person),
        queryFn: ({ signal }) => sparkDictation(signal),
        staleTime: 0,
        retry: false,
      });
      return answer.data.browserService;
    } catch {
      return false;
    }
  }, [person]);
  return { allowed: query.data?.data.browserService ?? false, recheck };
}
