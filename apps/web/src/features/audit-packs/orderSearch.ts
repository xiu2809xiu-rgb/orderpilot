import type { LookupSearch } from "@/components/form";
import { ordersList } from "@/lib/api/generated/endpoints/orders/orders";
import { isPlaced } from "./isPlaced";

/** As many as the other searches offer. */
const RESULTS = 10;
/** The list cannot be asked for placed orders alone, so enough are asked that drafts do not crowd them out. */
const ASKED = 50;

/** Orders by their number, their PO or their customer: those that have a pack. */
export const searchOrders: LookupSearch = async (query, signal) => {
  const { data } = await ordersList({ search: query, pageSize: ASKED }, signal);
  return data
    .filter(isPlaced)
    .slice(0, RESULTS)
    .map(({ orderNo, customerName, customerNo, externalDocumentNo }) => ({
      number: orderNo,
      name: customerName ?? customerNo,
      detail: externalDocumentNo,
    }));
};
