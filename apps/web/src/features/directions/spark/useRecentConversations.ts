import { useQuery } from "@tanstack/react-query";
import { sparkList } from "@/lib/api/generated/endpoints/spark/spark";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";

/** The short list the panel shows. Older ones are still kept. */
export const RECENT_CONVERSATIONS = 5;

export const recentKey = (person: string | undefined) =>
  ["spark", "recent", person] as const;

/**
 * The person's newest conversations, newest first. The key carries the
 * person, so what one person was shown is never the next person's list.
 */
export function useRecentConversations() {
  const person = useSessionStore((state) => state.session?.user.id);
  return useQuery(
    {
      queryKey: recentKey(person),
      queryFn: ({ signal }) =>
        sparkList({ page: 1, pageSize: RECENT_CONVERSATIONS }, signal),
      // Always asked again on opening: an answer that finished after a stop is new.
      staleTime: 0,
    },
    queryClient,
  );
}
