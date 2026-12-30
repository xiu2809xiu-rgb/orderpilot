import type { QueryClient, QueryState } from "@tanstack/react-query";
import type { LastPrice, LineValue } from "@/components/lines-grid";
import {
  getMasterDataAvailableStockQueryKey,
  getMasterDataLastPricesQueryKey,
  useMasterDataAvailableStock,
  useMasterDataLastPrices,
} from "@/lib/api/generated/endpoints/master-data/master-data";
import type {
  MasterDataAvailableStock200,
  MasterDataLastPrices200,
} from "@/lib/api/generated/model";
import type { OrderFormInput } from "./orderFormSchema";

/** Items by number, once each and in one order: what both look-ups ask for. */
export function askedItems(itemNos: readonly string[]): string {
  return [...new Set(itemNos)].sort().join(",");
}

/** The items on a form's lines, as the look-ups ask for them. */
export function itemsOn(lines: readonly Pick<LineValue, "item">[]): string {
  return askedItems(lines.flatMap((line) => line.item?.number ?? []));
}

/** What a look-up says of an item: its last price, that there is none, or null for one that is masked. */
export function lastPriceIn(
  answer: MasterDataLastPrices200,
  itemNo: string,
): LastPrice | "none" | null {
  const found = answer.data.find((entry) => entry.itemNo === itemNo);
  if (!found) return "none";
  const price = found.price.value;
  return typeof price === "string"
    ? { price, agreedOn: found.agreedOn, documentNo: found.documentNo }
    : null;
}

/**
 * Whether what the server knows of an order's items is still on its way: the
 * stock of each, and what the customer last paid. A form that opened before it
 * would say "Not known" for a moment, and its lines would grow when it comes.
 * A look-up that has failed once is not waited for: the lines say so, and
 * `LineContext` asks again.
 */
export function useLineFactsComing({
  itemNos,
  customerNo,
  priceMasked,
}: {
  /** As `askedItems` writes them. Empty asks nothing. */
  itemNos: string;
  /** Empty while the order has no customer: then no last price is asked for. */
  customerNo: string;
  priceMasked: boolean;
}): boolean {
  const stock = useMasterDataAvailableStock(
    { itemNos },
    { query: { enabled: itemNos !== "" } },
  );
  const prices = useMasterDataLastPrices(
    customerNo,
    { itemNos },
    { query: { enabled: itemNos !== "" && customerNo !== "" && !priceMasked } },
  );
  return [stock, prices].some(
    (query) => query.isLoading && query.failureCount === 0,
  );
}

/** What a question was answered with, unless asking it again has failed since. */
const answerOf = <Answer>(question: QueryState<Answer> | undefined) =>
  question?.status === "success" ? question.data : undefined;

/**
 * The values a form opens with, and beside each item what is already known of
 * it. `LineContext` writes the same a moment later, and keeps it current.
 */
export function withKnownFacts(
  client: QueryClient,
  values: OrderFormInput,
  priceMasked: boolean,
): OrderFormInput {
  const itemNos = itemsOn(values.lines);
  const stock = answerOf(
    client.getQueryState<MasterDataAvailableStock200>(
      getMasterDataAvailableStockQueryKey({ itemNos }),
    ),
  );
  const prices =
    values.customer === null || priceMasked
      ? undefined
      : answerOf(
          client.getQueryState<MasterDataLastPrices200>(
            getMasterDataLastPricesQueryKey(values.customer.number, {
              itemNos,
            }),
          ),
        );
  if (!stock && !prices) return values;
  return {
    ...values,
    lines: values.lines.map((line) => {
      if (!line.item) return line;
      const { number } = line.item;
      const found = stock?.data.find((entry) => entry.itemNo === number);
      return {
        ...line,
        unit: line.unit === "" ? (found?.unit ?? "") : line.unit,
        availableStock: found?.availableStock ?? line.availableStock,
        ...(prices ? { lastPrice: lastPriceIn(prices, number) } : {}),
      };
    }),
  };
}
