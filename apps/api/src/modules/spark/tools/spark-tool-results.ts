import type {
  ItemRow,
  MaskedField,
  SalesOrderDetail,
  SalesOrderRow,
  SparkSource,
} from "@orderpilot/shared";
import { z } from "zod";
import type {
  SparkDocumentList,
  SparkDocumentRead,
} from "../../documents/document-spark-read.service.js";

// What each of Spark's tools hands the model, and the sources it hands the
// run. Every result is built by NAMING the fields it keeps, one by one: a
// service's row is never spread or passed through, so a field added to a
// service later (a vendor, a bank detail, a customer's own reference, a cost)
// reaches the model only when someone adds it here and a reviewer sees it.
// The same projection feeds the run's sources, so what a person is shown as
// "looked at" is what the model was given. The schemas are exported because
// the offline mock reads a tool's result back through them.

/** The most items, orders and order lines one result holds, and so the most chips one tool adds. */
export const MAX_STOCK_ITEMS = 5;
export const MAX_ORDERS = 10;
export const MAX_ORDER_LINES = 20;
/** A free-text field is cut here: a description is a record's own text, and a long one is not an answer. */
const TEXT_CUT = 120;
/**
 * The most characters one result may have. The tool loop cuts a result at
 * 20,000 and appends a note, which would break its JSON and let the sources
 * show rows the model never saw. These caps keep every result far below that,
 * and a test holds them to this figure with the worst input.
 */
export const MAX_RESULT_CHARACTERS = 12_000;

/**
 * The first `end` characters, without a lone high surrogate at the cut: a
 * half of an emoji would reach the model as an ill-formed character.
 */
function head(text: string, end: number): string {
  const part = text.slice(0, Math.max(0, end));
  const last = part.charCodeAt(part.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? part.slice(0, -1) : part;
}

export const cut = (text: string): string =>
  text.length > TEXT_CUT ? `${head(text, TEXT_CUT - 1)}…` : text;

/** Money as the model gets it: a value, or the fact that the person's role may not see one. */
export const priceSchema = z.union([
  z.object({ hidden: z.literal(true), reason: z.string() }),
  z.object({ value: z.string(), currency: z.string() }),
]);
export type Price = z.infer<typeof priceSchema>;

/**
 * The services have already masked the field for the role. A masked field has
 * no value to forward, and a field that claims not to be masked but has none
 * is treated as masked, so nothing is ever guessed.
 */
function priceOf(field: MaskedField, currency: string): Price {
  if (field.masked || field.value === null) {
    return { hidden: true, reason: field.reason ?? "role" };
  }
  return { value: field.value, currency };
}

const shortageSchema = z.object({
  itemNo: z.string(),
  ordered: z.string(),
  availableStock: z.string(),
  shortBy: z.string(),
});

// ---- check_stock ----------------------------------------------------------

export const stockItemSchema = z.object({
  itemNo: z.string(),
  description: z.string(),
  partNumber: z.string(),
  brand: z.string(),
  unit: z.string(),
  onHand: z.string(),
  onSalesOrders: z.string(),
  onPurchaseOrders: z.string(),
  available: z.string(),
  availability: z.string(),
  unitPrice: priceSchema,
});

export const stockResultSchema = z.union([
  z.object({
    found: z.literal(true),
    /** How many items matched, which can be more than the items shown. */
    matched: z.int(),
    items: z.array(stockItemSchema),
  }),
  z.object({ found: z.literal(false), message: z.string() }),
]);
export type StockResult = z.infer<typeof stockResultSchema>;

/** What a tool returns, and the sources it adds to the run. */
export interface ToolOutput<T> {
  readonly result: T;
  readonly sources: readonly SparkSource[];
}

export function stockOutputOf(page: {
  readonly items: readonly ItemRow[];
  readonly total: number;
}): ToolOutput<StockResult> {
  const rows = page.items.slice(0, MAX_STOCK_ITEMS);
  if (rows.length === 0) {
    return {
      result: { found: false, message: "No item matches that search." },
      sources: [],
    };
  }
  return {
    result: {
      found: true,
      matched: page.total,
      items: rows.map((row) => ({
        itemNo: row.no,
        description: cut(row.description),
        partNumber: row.partNumber,
        brand: row.brand,
        unit: row.baseUnitOfMeasure,
        onHand: row.inventory,
        onSalesOrders: row.qtyOnSalesOrder,
        onPurchaseOrders: row.qtyOnPurchOrder,
        available: row.availableStock,
        availability: row.availability,
        unitPrice: priceOf(row.unitPrice, "USD"),
      })),
    },
    sources: rows.map((row) => ({
      kind: "item" as const,
      id: row.no,
      label: `Item ${row.no}, ${cut(row.description)}`.slice(0, 200),
    })),
  };
}

// ---- find_orders and get_order -------------------------------------------

const orderRowSchema = z.object({
  orderNo: z.string(),
  customerNo: z.string(),
  customerName: z.string().nullable(),
  orderDate: z.string(),
  shipmentDate: z.string().nullable(),
  status: z.string().nullable(),
  captureState: z.string().nullable(),
  amount: priceSchema,
  shortage: shortageSchema.nullable(),
  shortageCount: z.int(),
});
export type OrderRowResult = z.infer<typeof orderRowSchema>;

export const ordersResultSchema = z.union([
  z.object({
    found: z.literal(true),
    matched: z.int(),
    orders: z.array(orderRowSchema),
  }),
  z.object({ found: z.literal(false), message: z.string() }),
]);
export type OrdersResult = z.infer<typeof ordersResultSchema>;

const orderLineSchema = z.object({
  lineNo: z.int(),
  itemNo: z.string(),
  description: z.string(),
  quantity: z.string(),
  qtyToShip: z.string(),
  unitPrice: priceSchema,
  lineAmount: priceSchema,
  shortBy: z.string().nullable(),
});

export const orderResultSchema = z.union([
  z.object({
    found: z.literal(true),
    order: orderRowSchema.extend({
      lineCount: z.int(),
      lines: z.array(orderLineSchema),
    }),
  }),
  z.object({ found: z.literal(false), message: z.string() }),
]);
export type OrderResult = z.infer<typeof orderResultSchema>;

/**
 * An order as a row of Spark's answer. The customer's own document number, the
 * Navision number, the prepayment and the version are left out on purpose: the
 * question is where an order stands, and none of them answers it.
 */
function orderRowOf(row: SalesOrderRow): OrderRowResult {
  return {
    orderNo: row.orderNo,
    customerNo: row.customerNo,
    customerName: row.customerName === null ? null : cut(row.customerName),
    orderDate: row.orderDate,
    shipmentDate: row.shipmentDate,
    status: row.workflowStatus,
    captureState: row.captureState,
    amount: priceOf(row.amount, row.currencyCode),
    shortage:
      row.shortage === null
        ? null
        : {
            itemNo: row.shortage.itemNo,
            ordered: row.shortage.ordered,
            availableStock: row.shortage.availableStock,
            shortBy: row.shortage.shortBy,
          },
    shortageCount: row.shortageCount,
  };
}

const orderSourceOf = (orderNo: string): SparkSource => ({
  kind: "order",
  id: orderNo,
  label: `Order ${orderNo}`,
});

export function ordersOutputOf(page: {
  readonly items: readonly SalesOrderRow[];
  readonly total: number;
}): ToolOutput<OrdersResult> {
  const rows = page.items.slice(0, MAX_ORDERS);
  if (rows.length === 0) {
    return {
      result: { found: false, message: "No order matches that search." },
      sources: [],
    };
  }
  return {
    result: { found: true, matched: page.total, orders: rows.map(orderRowOf) },
    sources: rows.map((row) => orderSourceOf(row.orderNo)),
  };
}

export const NO_SUCH_ORDER = "There is no order with that number.";

export function orderOutputOf(
  detail: SalesOrderDetail,
): ToolOutput<OrderResult> {
  return {
    result: {
      found: true,
      order: {
        ...orderRowOf(detail),
        lineCount: detail.lines.length,
        lines: detail.lines.slice(0, MAX_ORDER_LINES).map((line) => ({
          lineNo: line.lineNo,
          itemNo: line.itemNo,
          description: cut(line.description),
          quantity: line.quantity,
          qtyToShip: line.qtyToShip,
          unitPrice: priceOf(line.unitPrice, detail.currencyCode),
          lineAmount: priceOf(line.lineAmount, detail.currencyCode),
          shortBy: line.shortBy,
        })),
      },
    },
    sources: [orderSourceOf(detail.orderNo)],
  };
}

export const notFoundOrder = (): ToolOutput<OrderResult> => ({
  result: { found: false, message: NO_SUCH_ORDER },
  sources: [],
});

// ---- find_documents and get_document ---------------------------------------

/** The most uploads one list shows. */
export const MAX_DOCUMENTS = 10;
/** The most fields, and the most characters of one page's text, one read gives the model. */
export const MAX_DOCUMENT_FIELDS = 40;
export const MAX_PAGE_TEXT = 4_000;

const documentListedSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  pageCount: z.int().nullable(),
  uploadedAt: z.string(),
  readable: z.boolean(),
});

export const documentsResultSchema = z.union([
  z.object({
    found: z.literal(true),
    documents: z.array(documentListedSchema),
    /** True when more uploads matched than are shown. */
    more: z.boolean(),
  }),
  z.object({ found: z.literal(false), message: z.string() }),
]);
export type DocumentsResult = z.infer<typeof documentsResultSchema>;

const documentFieldSchema = z.object({
  /** The field's own name, such as poNumber or lines.unitPrice[0]. */
  id: z.string(),
  value: z.string().nullable(),
  confidence: z.number(),
  uncertain: z.boolean(),
  page: z.int().nullable(),
  review: z.string(),
});

const documentDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  pageCount: z.int(),
  /** The page whose text is given, or null when the document has no such page. */
  page: z.int().nullable(),
  fields: z.array(documentFieldSchema),
  /** Fields left out to keep the result short. */
  fieldsOmitted: z.int(),
  pageText: z.string(),
  truncated: z.boolean(),
  /** Pieces of the page left out because nobody can see them. Only the count. */
  hiddenSegmentsDropped: z.int(),
});

export const documentResultSchema = z.union([
  z.object({
    found: z.literal(true),
    readable: z.literal(true),
    document: documentDetailSchema,
  }),
  z.object({
    found: z.literal(true),
    readable: z.literal(false),
    reason: z.enum(["price_hidden", "real_origin", "not_ready"]),
    status: z.string().optional(),
  }),
  z.object({ found: z.literal(false), message: z.string() }),
]);
export type DocumentResult = z.infer<typeof documentResultSchema>;

export const NO_SUCH_DOCUMENT =
  "There is no upload of yours with that id. Use find_documents to list yours.";
export const NO_DOCUMENTS = "You have no upload that I can read.";

export function documentsOutputOf(
  list: SparkDocumentList,
): ToolOutput<DocumentsResult> {
  if (list.kind === "refused") {
    return {
      result: {
        found: false,
        message: "Your role may not have uploads read to it.",
      },
      sources: [],
    };
  }
  if (list.documents.length === 0) {
    return { result: { found: false, message: NO_DOCUMENTS }, sources: [] };
  }
  return {
    result: {
      found: true,
      more: list.more,
      documents: list.documents.slice(0, MAX_DOCUMENTS).map((document) => ({
        id: document.id,
        name: cut(document.name),
        status: document.status,
        pageCount: document.pageCount,
        uploadedAt: document.uploadedAt.toISOString(),
        readable: document.readable,
      })),
    },
    // A list is not a reading: it adds no chip.
    sources: [],
  };
}

export const notFoundDocument = (): ToolOutput<DocumentResult> => ({
  result: { found: false, message: NO_SUCH_DOCUMENT },
  sources: [],
});

const jsonLength = (value: unknown): number => JSON.stringify(value).length;

/**
 * What one read gives the model, kept under MAX_RESULT_CHARACTERS as JSON. It
 * measures the JSON and not the raw text: a quote or a backslash costs two
 * characters there. Fields go first from the end (the model is told how many),
 * then the page's text is shortened. The loop's own cut at 20,000 would break
 * the JSON and never has to fire.
 */
function fitDocument(
  detail: z.infer<typeof documentDetailSchema>,
): z.infer<typeof documentDetailSchema> {
  const wrap = (document: typeof detail): DocumentResult => ({
    found: true,
    readable: true,
    document,
  });
  let fitted = detail;
  while (
    fitted.fields.length > 0 &&
    jsonLength(wrap(fitted)) > MAX_RESULT_CHARACTERS
  ) {
    fitted = {
      ...fitted,
      fields: fitted.fields.slice(0, -1),
      fieldsOmitted: fitted.fieldsOmitted + 1,
    };
  }
  while (
    fitted.pageText.length > 0 &&
    jsonLength(wrap(fitted)) > MAX_RESULT_CHARACTERS
  ) {
    const over = jsonLength(wrap(fitted)) - MAX_RESULT_CHARACTERS;
    fitted = {
      ...fitted,
      pageText: head(fitted.pageText, fitted.pageText.length - over),
      truncated: true,
    };
  }
  return fitted;
}

export function documentOutputOf(
  read: SparkDocumentRead,
): ToolOutput<DocumentResult> {
  switch (read.kind) {
    case "not_found":
      return notFoundDocument();
    case "refused":
      return {
        result: { found: true, readable: false, reason: read.reason },
        sources: [],
      };
    case "not_ready":
      return {
        result: {
          found: true,
          readable: false,
          reason: "not_ready",
          status: read.status,
        },
        sources: [],
      };
    case "read": {
      const kept = read.fields.slice(0, MAX_DOCUMENT_FIELDS);
      const detail = fitDocument({
        id: read.id,
        name: cut(read.name),
        status: read.status,
        pageCount: read.pageCount,
        page: read.page,
        fields: kept.map((field) => ({
          id: field.id,
          value: field.value === null ? null : cut(field.value),
          confidence: field.confidence,
          uncertain: field.uncertain,
          page: field.page,
          review: field.review,
        })),
        fieldsOmitted: read.fields.length - kept.length,
        pageText: head(read.pageText, MAX_PAGE_TEXT),
        truncated: read.truncated || read.pageText.length > MAX_PAGE_TEXT,
        hiddenSegmentsDropped: read.hiddenSegmentsDropped,
      });
      return {
        result: { found: true, readable: true, document: detail },
        sources: [
          {
            kind: "document",
            id: read.id,
            label: (read.page === null
              ? `Document ${cut(read.name)}`
              : `Document ${cut(read.name)}, page ${String(read.page)}`
            ).slice(0, 200),
            ...(read.page === null ? {} : { page: read.page }),
          },
        ],
      };
    }
  }
}
