import { apiPath } from "@orderpilot/shared";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiClient } from "@/lib/api/instance";

// A list that holds samples beside stored records says how many match. The
// others say nothing about samples, because they have none.
const listSchema = z.object({
  meta: z.object({ total: z.number(), samples: z.number().default(0) }),
});

/** What a list says about its size. */
export interface ListCount {
  /** The list's own total, so a count cannot disagree with the page it opens. */
  readonly total: number;
  /** The samples behind the same filters. They are never part of a count of work. */
  readonly samples: number;
}

/**
 * A count changes when anyone works. The live updates tell of it within
 * seconds. It also asks again by itself, every half minute while somebody is at
 * the tab and when they come back to it, for when the updates do not arrive.
 */
export const KEEP_FRESH = {
  refetchInterval: 30_000,
  refetchOnWindowFocus: true,
} as const;

async function countOf(api: string, signal: AbortSignal): Promise<ListCount> {
  const joiner = api.includes("?") ? "&" : "?";
  const body = await apiClient.request<unknown>({
    method: "GET",
    url: apiPath(`${api}${joiner}pageSize=1`),
    signal,
  });
  return listSchema.parse(body).meta;
}

/** One key for one list: whoever asks about it shares the answer. */
export function listCountQuery(api: string) {
  return queryOptions({
    queryKey: ["list-count", api],
    queryFn: ({ signal }) => countOf(api, signal),
    meta: { address: api, whenChanged: "at once" },
    ...KEEP_FRESH,
  });
}

/**
 * The total of an API list. A home tile and a menu entry that name the same
 * list share one query key, so they show one number and cost one request.
 * With `enabled` false nothing is requested: pass it when the role may not
 * read the list. It goes through `apiClient`, because the shell holds it and
 * the generated client would join the entry bundle.
 */
export function useListCount(api: string, enabled = true) {
  return useQuery({
    ...listCountQuery(api),
    enabled,
    select: (count) => count.total,
  });
}

/** How many samples the same list leaves out, from the same request. */
export function useSampleCount(api: string, enabled = true): number {
  const samples = useQuery({
    ...listCountQuery(api),
    enabled,
    select: (count) => count.samples,
  });
  return samples.data ?? 0;
}
