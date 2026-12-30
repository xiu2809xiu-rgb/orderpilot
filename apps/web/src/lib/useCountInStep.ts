import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { listCountQuery, type ListCount } from "./useListCount";

interface CountedList {
  /** What the open page shows. Leave it out until the page has an answer for these filters. */
  readonly count: ListCount | undefined;
  /** When that answer came: the query's `dataUpdatedAt`. */
  readonly updatedAt: number;
  readonly refetch: (options: { cancelRefetch: boolean }) => unknown;
}

/**
 * Keeps an open page and the count that leads to it the same. They are two
 * requests, so one of them is older, and the newer one is right: a newer page
 * writes its size into the count, and a newer count that differs makes the
 * page ask again. Without it the menu and the page would show two numbers
 * until the older one's next turn. It asks the server for nothing of its own.
 */
export function useCountInStep(
  api: string,
  { count, updatedAt, refetch }: CountedList,
): void {
  const client = useQueryClient();
  const known = useQuery({ ...listCountQuery(api), enabled: false });
  const total = count?.total;
  const samples = count?.samples;
  const latest = known.data;
  const latestAt = known.dataUpdatedAt;

  useEffect(() => {
    if (total === undefined || samples === undefined) return;
    if (!latest || latestAt < updatedAt) {
      client.setQueryData(
        listCountQuery(api).queryKey,
        { total, samples },
        { updatedAt },
      );
    } else if (latest.total !== total || latest.samples !== samples) {
      // A request that is already on its way brings the answer.
      void refetch({ cancelRefetch: false });
    }
  }, [api, client, latest, latestAt, refetch, samples, total, updatedAt]);
}
