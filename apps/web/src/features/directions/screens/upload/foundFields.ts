import type { DocumentFieldReason, DocumentFieldKey } from "@orderpilot/shared";
import type { DocumentsFields200DataFieldsItem } from "@/lib/api/generated/model";

export type FoundField = DocumentsFields200DataFieldsItem;

/**
 * The word of each field key. A key with a dot in it ("lines.unitPrice")
 * cannot be a key of the words file, so the line keys are spelt out here, and
 * a test holds that every key has its word.
 */
const NAME_OF: Readonly<Record<DocumentFieldKey, string>> = {
  customerName: "customerName",
  customerNumber: "customerNumber",
  poNumber: "poNumber",
  poDate: "poDate",
  requiredDate: "requiredDate",
  currency: "currency",
  incoterms: "incoterms",
  paymentTerms: "paymentTerms",
  billTo: "billTo",
  shipTo: "shipTo",
  buyerContact: "buyerContact",
  "lines.partNumber": "linesPartNumber",
  "lines.description": "linesDescription",
  "lines.quantity": "linesQuantity",
  "lines.unitPrice": "linesUnitPrice",
  "lines.amount": "linesAmount",
  subtotal: "subtotal",
  tax: "tax",
  freight: "freight",
  total: "total",
  piNumber: "piNumber",
  piDate: "piDate",
  validUntil: "validUntil",
  invoiceNumber: "invoiceNumber",
  invoiceDate: "invoiceDate",
  dueDate: "dueDate",
  packingListNumber: "packingListNumber",
  packingListDate: "packingListDate",
  amountDue: "amountDue",
  balanceDue: "balanceDue",
  totalQuantity: "totalQuantity",
};

/** The key of a field's name in the words file. */
export const nameKey = (key: DocumentFieldKey) => `found.names.${NAME_OF[key]}`;

/**
 * The reasons that say a reading was confirmed, or only note how it was made.
 * They are never shown as a reason to check: a field is "to check" for what
 * lowered its confidence, and a note that it was found where the reader
 * pointed is not that.
 */
const NOT_LOWERING: readonly DocumentFieldReason[] = [
  "found_where_pointed",
  "format_checked",
  "line_adds_up",
  "total_adds_up",
  "matched_ignoring_spacing",
  "ids_dropped",
];

export const lowering = (field: FoundField) =>
  field.reasons.filter((reason) => !NOT_LOWERING.includes(reason));

/** The fields as the list shows them: the ones the reader was unsure of, decided or not, then the rest, each in the server's review order. */
export function splitFound(fields: readonly FoundField[]) {
  return {
    unsure: fields.filter((field) => field.uncertain),
    found: fields.filter((field) => !field.uncertain),
  };
}

/** A field is on the page when it has a page and a box to draw there. */
export const isOnPage = (field: FoundField) =>
  field.page !== null && field.box !== null;

/** "Line 2" for a field of the second item line, null for a header or a total. */
export function lineOf(field: FoundField): number | null {
  return field.lineIndex === null ? null : field.lineIndex + 1;
}

export const boxId = (field: FoundField) => `found-box-${field.id}`;
export const rowId = (field: FoundField) => `found-row-${field.id}`;

/** What a field says, on one line, for a label that is read aloud. */
export const spoken = (field: FoundField) =>
  (field.value ?? field.printed ?? "").replaceAll("\n", ", ");

/** Brings an element into view, where the browser can (jsdom cannot). */
export function bringIntoView(element: HTMLElement | null) {
  if (element && "scrollIntoView" in element) {
    element.scrollIntoView({ block: "nearest" });
  }
}
