import { z } from "zod";
import {
  WriteFailure,
  type WriteResult,
} from "../domain/writable-connector.js";
import { ConnectorError } from "../domain/system-connector.js";
import type {
  CustomerCreate,
  PurchaseOrderCreate,
  PurchaseOrderReceive,
} from "../writes/domain/write-command.js";
const text = z.string();

/** What a created record answers: its id and number. The mock's other fields are dropped. */
const createdWireSchema = z.object({ id: text, number: text });
const lineCreatedWireSchema = z.object({ id: text });
const orderLookupWireSchema = z.object({
  id: text,
  number: text,
  vendorNumber: text,
});
const orderLineWireSchema = z.object({
  lineObjectNumber: text,
  quantity: z.number(),
  receivedQuantity: z.number(),
  directUnitCost: z.number(),
});

/** Statuses that mean the system looked at the request and said no: nothing was written. */
const REFUSED = new Set([400, 403, 404, 405, 409, 412, 413, 422]);

/** What the functions below need of the adapter, so they hold no network code of their own. */
export interface WriteContext {
  /** `{apiUrl}/companies({id})`, with the id percent-encoded. */
  readonly companyUrl: string;
  /** One POST, never retried. A 2xx with no body is null. */
  post<T>(url: string, body: unknown, schema: z.ZodType<T> | null): Promise<T>;
  /** Every page of a GET, retried as reads are: nothing is changed by it. */
  readAll<T>(url: string, schema: z.ZodType<T>): Promise<T[]>;
}

type Reference = NonNullable<WriteResult["reference"]>;

/**
 * Turns what a failed POST threw into what the person is told. A refusal that
 * names a status in `REFUSED` wrote nothing; a failure before the request went
 * out sent nothing; everything else may have been applied, so it is unknown.
 */
export function failureOf(
  error: unknown,
  reference: WriteResult["reference"],
  steps: number,
  afterHeader: boolean,
): WriteFailure {
  if (error instanceof WriteFailure) return error;
  if (!(error instanceof ConnectorError)) {
    return new WriteFailure("unknown", reference, steps, null);
  }
  const status = statusOf(error);
  let outcome: WriteFailure["outcome"];
  if (error.reason === "bad-status" && status !== null && REFUSED.has(status)) {
    outcome = "rejected";
  } else if (
    error.reason === "auth" ||
    error.reason === "company-not-found" ||
    (error.reason === "bad-shape" && error.diagnostic?.startsWith("url:")) ||
    (error.reason === "timeout" && error.diagnostic === "deadline")
  ) {
    outcome = "not-sent";
  } else {
    outcome = "unknown";
  }
  // Once a header exists, whatever stopped the next step leaves a half-made order.
  if (afterHeader && reference !== null) {
    return new WriteFailure("partial", reference, steps, error.remoteCode);
  }
  return new WriteFailure(outcome, reference, steps, error.remoteCode);
}

function statusOf(error: ConnectorError): number | null {
  const prefix = "status: ";
  if (error.diagnostic?.startsWith(prefix) !== true) return null;
  const value = Number(error.diagnostic.slice(prefix.length));
  return Number.isInteger(value) ? value : null;
}

const asNumber = (value: string): number => Number(value);

export async function writeCustomer(
  ctx: WriteContext,
  command: CustomerCreate,
): Promise<WriteResult> {
  // Field by field and never a spread: a field the mock does not know is a 400, and the command's `operation` is ours.
  const body = {
    displayName: command.displayName,
    country: command.country,
    ...(command.addressLine1 === undefined
      ? {}
      : { addressLine1: command.addressLine1 }),
    ...(command.addressLine2 === undefined
      ? {}
      : { addressLine2: command.addressLine2 }),
    ...(command.city === undefined ? {} : { city: command.city }),
    ...(command.state === undefined ? {} : { state: command.state }),
    ...(command.postalCode === undefined
      ? {}
      : { postalCode: command.postalCode }),
    ...(command.taxRegistrationNumber === undefined
      ? {}
      : { taxRegistrationNumber: command.taxRegistrationNumber }),
    ...(command.paymentTermsCode === undefined
      ? {}
      : { paymentTermsCode: command.paymentTermsCode }),
    ...(command.currencyCode === undefined
      ? {}
      : { currencyCode: command.currencyCode }),
  };
  try {
    const made = await ctx.post(
      `${ctx.companyUrl}/customers`,
      body,
      createdWireSchema,
    );
    return { reference: { kind: "customer", number: made.number }, steps: 1 };
  } catch (error) {
    throw failureOf(error, null, 0, false);
  }
}

export async function writePurchaseOrder(
  ctx: WriteContext,
  command: PurchaseOrderCreate,
): Promise<WriteResult> {
  const header = {
    vendorNumber: command.vendorNo,
    ...(command.orderDate === undefined
      ? {}
      : { orderDate: command.orderDate }),
    ...(command.expectedReceiptDate === undefined
      ? {}
      : { expectedReceiptDate: command.expectedReceiptDate }),
  };
  let made: z.infer<typeof createdWireSchema>;
  try {
    made = await ctx.post(
      `${ctx.companyUrl}/purchaseOrders`,
      header,
      createdWireSchema,
    );
  } catch (error) {
    throw failureOf(error, null, 0, false);
  }
  const reference: Reference = { kind: "purchase-order", number: made.number };
  let steps = 1;
  for (const line of command.lines) {
    try {
      await ctx.post(
        `${ctx.companyUrl}/purchaseOrders(${encodeURIComponent(made.id)})/purchaseOrderLines`,
        {
          lineObjectNumber: line.itemNo,
          quantity: asNumber(line.quantity),
          ...(line.unitCost === undefined
            ? {}
            : { directUnitCost: asNumber(line.unitCost) }),
        },
        lineCreatedWireSchema,
      );
    } catch (error) {
      // The header exists and there is no delete: a person finishes or removes it.
      throw failureOf(error, reference, steps, true);
    }
    steps += 1;
  }
  return { reference, steps };
}

/** Units of 0.00001, the precision Business Central keeps, so that a sum is exact: 0.1 and 0.2 make 0.3. */
const exact = (value: number): number => Math.round(value * 100_000);

interface LineToCome {
  readonly no: string;
  /** Still to come, in exact units. */
  readonly quantity: number;
  readonly unitCost: number;
}

/** What is still to come of each item at each unit cost. A line received in full adds nothing. */
function toCome(lines: readonly LineToCome[]): Map<string, number> {
  const sums = new Map<string, number>();
  for (const line of lines) {
    if (line.quantity === 0) continue;
    const key = `${line.no} ${String(exact(line.unitCost))}`;
    sums.set(key, (sums.get(key) ?? 0) + line.quantity);
  }
  return sums;
}

/**
 * Whether the receipt would post what the approver was shown: the same items,
 * with the same quantity still to come, at the same unit cost.
 */
function sameLines(
  found: readonly z.infer<typeof orderLineWireSchema>[],
  expected: PurchaseOrderReceive["expected"]["lines"],
): boolean {
  const order = toCome(
    found.map((line) => ({
      no: line.lineObjectNumber,
      quantity: exact(line.quantity) - exact(line.receivedQuantity),
      unitCost: line.directUnitCost,
    })),
  );
  const shown = toCome(
    expected.map((line) => ({
      no: line.itemNo,
      quantity: exact(asNumber(line.quantity)),
      unitCost: asNumber(line.unitCost),
    })),
  );
  return (
    order.size === shown.size &&
    [...order].every(([key, quantity]) => shown.get(key) === quantity)
  );
}

export async function receivePurchaseOrder(
  ctx: WriteContext,
  command: PurchaseOrderReceive,
  filterOf: (no: string) => string,
): Promise<WriteResult> {
  const reference: Reference = {
    kind: "purchase-order",
    number: command.purchaseOrderNo,
  };
  let id: string;
  try {
    const orders = (
      await ctx.readAll(
        `${ctx.companyUrl}/purchaseOrders?$filter=${encodeURIComponent(filterOf(command.purchaseOrderNo))}`,
        orderLookupWireSchema,
      )
    ).filter((order) => order.number === command.purchaseOrderNo);
    const [order, ...others] = orders;
    if (order === undefined || others.length > 0) {
      throw new WriteFailure("rejected", reference, 0, "order-not-found");
    }
    const lines = await ctx.readAll(
      `${ctx.companyUrl}/purchaseOrders(${encodeURIComponent(order.id)})/purchaseOrderLines`,
      orderLineWireSchema,
    );
    // What was approved is what is received: anything else changed since the preview.
    if (
      order.vendorNumber !== command.expected.vendorNo ||
      !sameLines(lines, command.expected.lines)
    ) {
      throw new WriteFailure("rejected", reference, 0, "expected-differs");
    }
    id = order.id;
  } catch (error) {
    // Nothing that changes anything was sent yet, so a failed lookup is not-sent.
    if (error instanceof WriteFailure) throw error;
    const failure = failureOf(error, reference, 0, false);
    throw new WriteFailure("not-sent", reference, 0, failure.code);
  }
  try {
    await ctx.post(
      `${ctx.companyUrl}/purchaseOrders(${encodeURIComponent(id)})/Microsoft.NAV.receiveAndInvoice`,
      {},
      null,
    );
  } catch (error) {
    throw failureOf(error, reference, 0, false);
  }
  return { reference, steps: 1 };
}
