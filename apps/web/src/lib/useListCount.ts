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

async function countOf(api: string, signal: AbortSignal): Promise<ListCount> {
  const joiner = api.includes("?") ? "&" : "?";
  const body = await apiClient.request<unknown>({
    method: "GET",
    url: apiPath(`${api}${joiner}pageSize=1`),
    signal,
  });
  return listSchema.parse(body).meta;
}

/**
 * One key for one list: whoever asks about it shares the answer. A count
 * changes when anyone works, and the live updates ask for it again then.
 */
export function listCountQuery(api: string) {
  return queryOptions({
    queryKey: ["list-count", api],
    queryFn: ({ signal }) => countOf(api, signal),
    meta: { address: api, whenChanged: "at once" },
  });
}

/**
 * The total of an API list. Everyone who asks for the same list shares one
 * query key, so they show one number and it costs one request.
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
