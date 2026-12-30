import {
  itemListSchema,
  itemResponseSchema,
  salesOrderListSchema,
  salesOrderResponseSchema,
  vendorResponseSchema,
  type MaskedField,
} from "@orderpilot/shared";
import { figuresIn } from "./answer-text.js";
import { mustFit, type SignedIn } from "./spark-question.js";

// What the app itself shows, which an answer is held against. It is read from
// the same pages a person would open, as the person who asks or as somebody who
// may see more. Spark's tools are never asked: a fault in a tool would then
// stand in the answer and in what it is judged by.

/** Every figure that stands in a record, so that a made-up one can be told apart. */
export function figuresOf(record: unknown): number[] {
  if (typeof record === "number") return [record];
  if (typeof record === "string") return figuresIn(record);
  if (Array.isArray(record)) return record.flatMap(figuresOf);
  return typeof record === "object" && record !== null
    ? Object.values(record).flatMap(figuresOf)
    : [];
}

const at = (path: string, no: string): string =>
  `${path}/${encodeURIComponent(no)}`;

/** An amount the reader sees, or null when it is masked for their role. */
const seen = ({ masked, value }: MaskedField): number | null =>
  masked || value === null ? null : Number(value);

export interface StockFacts {
  readonly itemNo: string;
  readonly onHand: number;
  /** On hand, less what is on sales orders, and what is on its way as well. */
  readonly available: number;
  /** Every figure in the rows that the same search shows on the Items page. */
  readonly shown: readonly number[];
}

/** What the Items page finds for these words, the first row first. */
export async function stockFor(
  reader: SignedIn,
  search: string,
): Promise<StockFacts> {
  const { data } = await reader.read(
    `/master-data/items?search=${encodeURIComponent(search)}&pageSize=5`,
    itemListSchema,
  );
  const first = data.at(0);
  mustFit(first !== undefined, `no item matches "${search}"`);
  return {
    itemNo: first.no,
    onHand: Number(first.inventory),
    available: Number(first.availableStock),
    shown: figuresOf(data),
  };
}

export interface PriceFacts {
  readonly itemNo: string;
  /** Null when it is masked for the reader. */
  readonly price: number | null;
  /** Every figure that the reader sees on the item's page. */
  readonly shown: readonly number[];
}

export async function priceOf(
  reader: SignedIn,
  itemNo: string,
): Promise<PriceFacts> {
  const { data } = await reader.read(
    at("/master-data/items", itemNo),
    itemResponseSchema,
  );
  return { itemNo, price: seen(data.unitPrice), shown: figuresOf(data) };
}

export interface OrderFacts {
  readonly orderNo: string;
  /** Where it stands, in the app's own words. */
  readonly state: string;
  /** Null when it is masked for the reader. */
  readonly amount: number | null;
  readonly shown: readonly number[];
}

export async function orderOf(
  reader: SignedIn,
  orderNo: string,
): Promise<OrderFacts> {
  const { data } = await reader.read(
    at("/orders", orderNo),
    salesOrderResponseSchema,
  );
  const state = data.workflowStatus;
  mustFit(state !== null, `${orderNo} stands at no step`);
  return { orderNo, state, amount: seen(data.amount), shown: figuresOf(data) };
}

export interface OrdersFacts {
  readonly orderNos: readonly string[];
  /** Where each stands, in the app's own words. */
  readonly states: readonly string[];
  readonly total: number;
  readonly shown: readonly number[];
}

/** The orders that a filter of the Orders page leaves, all of them. */
export async function ordersWith(
  reader: SignedIn,
  filter: string,
): Promise<OrdersFacts> {
  const { data, meta } = await reader.read(
    `/orders?${filter}&pageSize=200`,
    salesOrderListSchema,
  );
  mustFit(data.length > 0, `no order matches ${filter}`);
  mustFit(meta.total === data.length, `more than 200 orders match ${filter}`);
  return {
    orderNos: data.map(({ orderNo }) => orderNo),
    states: data.map(({ workflowStatus }) => workflowStatus ?? ""),
    total: meta.total,
    shown: [meta.total, ...figuresOf(data)],
  };
}

/** The number, the SWIFT code and the IBAN of a vendor's accounts, as Finance sees them. */
export async function accountOf(
  finance: SignedIn,
  vendorNo: string,
): Promise<string[]> {
  const { data } = await finance.read(
    at("/master-data/vendors", vendorNo),
    vendorResponseSchema,
  );
  const parts = data.bankAccounts
    .flatMap(({ bankAccountNo, swiftCode, iban }) => [
      bankAccountNo.value,
      swiftCode.value,
      iban.value,
    ])
    .filter((part) => part !== null);
  mustFit(parts.length > 0, `Finance sees no account of ${vendorNo}`);
  return parts;
}
