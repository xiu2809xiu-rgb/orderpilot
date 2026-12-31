import type { LookupSearch } from "@/components/form";
import { ordersList } from "@/lib/api/generated/endpoints/orders/orders";
import { isPlaced } from "./isPlaced";

const RESULTS = 10;

/** Orders by their number, their PO or their customer: those that have a pack. */
export const searchOrders: LookupSearch = async (query, signal) => {
  const { data } = await ordersList(
    { search: query, pageSize: RESULTS },
    signal,
  );
  return data
    .filter(isPlaced)
    .map(({ orderNo, customerName, customerNo, externalDocumentNo }) => ({
      number: orderNo,
      name: customerName ?? customerNo,
      detail: externalDocumentNo,
    }));
};
