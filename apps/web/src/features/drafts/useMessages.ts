import { useSearchParams } from "react-router";
import { useDraftsList } from "@/lib/api/generated/endpoints/drafts/drafts";
import { NOW } from "./useDraftActions";

export const MESSAGES_PAGE_SIZE = 50;
const LAST_PAGE = 100_000;

/** The order's messages, newest first. The page is in the address, as every list's is. */
export function useMessages(orderNo: string) {
  const [params, setParams] = useSearchParams();
  const asked = Number.parseInt(params.get("mpage") ?? "1", 10);
  const page = asked >= 1 && asked <= LAST_PAGE ? asked : 1;
  const list = useDraftsList(
    {
      subjectType: "ORDER",
      subjectNo: orderNo,
      page,
      pageSize: MESSAGES_PAGE_SIZE,
    },
    // Offline, a read that only waits would pass for a read that was made.
    { query: { networkMode: NOW } },
  );
  const setPage = (next: number) => {
    const copy = new URLSearchParams(params);
    if (next <= 1) copy.delete("mpage");
    else copy.set("mpage", String(next));
    setParams(copy, { replace: true });
  };
  return { list, page, setPage };
}
