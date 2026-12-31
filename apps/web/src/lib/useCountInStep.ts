import { hashKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { listCountQuery, type ListCount } from "./useListCount";

/** The query with which a page shows a list, as the generated client returns it. */
interface ShownList {
  readonly queryKey: readonly unknown[];
  readonly dataUpdatedAt: number;
  readonly isFetching: boolean;
}

/**
 * Keeps the count that leads to a page the same as the page, for as long as it
 * is open: the page writes its own size into the count. They are two requests,
 * so without it the menu and the page would show two numbers after a change
 * between them. The live updates keep the page right, and leave the count to
 * it meanwhile, so a number never runs ahead of rows that wait for the person.
 *
 * Give the `count` once the list has an answer for these filters. It asks the
 * server for nothing of its own.
 */
export function useCountInStep(
  api: string,
  list: ShownList,
  count: ListCount | undefined,
): void {
  const client = useQueryClient();
  const total = count?.total;
  const samples = count?.samples;
  const counted = listCountQuery(api);
  const { data: known } = useQuery({
    ...counted,
    enabled: false,
    meta: {
      ...counted.meta,
      ...(count ? { broughtBy: hashKey(list.queryKey) } : {}),
    },
  });
  const { dataUpdatedAt: updatedAt, isFetching } = list;

  useEffect(() => {
    // An answer that is on its way to the page knows better than what it shows.
    if (total === undefined || samples === undefined || isFetching) return;
    if (known?.total === total && known.samples === samples) return;
    client.setQueryData(
      listCountQuery(api).queryKey,
      { total, samples },
      { updatedAt },
    );
  }, [api, client, isFetching, known, samples, total, updatedAt]);
}
