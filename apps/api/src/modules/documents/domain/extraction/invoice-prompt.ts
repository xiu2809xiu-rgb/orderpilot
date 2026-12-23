import {
  DOCUMENT_FIELD_SETS,
  INVOICE_DOCUMENT_HEADER_KEYS,
  INVOICE_DOCUMENT_LINE_KEYS,
  INVOICE_DOCUMENT_TOTAL_KEYS,
} from "@orderpilot/shared";
import {
  CONTINUATION_LINE,
  DATA_BLOCK_LINE,
  fieldAnswerLines,
  lineLimitLine,
} from "./field-prompt-lines.js";
import { invoiceWireAnswerSchema } from "./invoice-wire-schema.js";
import { DOCUMENT_SHOWN_LINES } from "./po-prompt.js";

// The call that reads an invoice (A-2, ADR 0096). The same shape as the PI's
// call (pi-prompt.ts says why): it runs only after a person has decided the
// type, names the seller and the customer by role, and has no field for bank
// details. Any word of the call changes the version.

export const EXTRACT_INVOICE_FEATURE = "extract-invoice";
/** Changes with any word of the call. */
export const EXTRACT_INVOICE_PROMPT_VERSION = "extract-invoice/1";
export const INVOICE_DOCUMENT_LABEL = "document:invoice";

type InvoiceKey =
  | (typeof INVOICE_DOCUMENT_HEADER_KEYS)[number]
  | `lines.${(typeof INVOICE_DOCUMENT_LINE_KEYS)[number]}`
  | (typeof INVOICE_DOCUMENT_TOTAL_KEYS)[number];

/** What each field is, in the words the model reads. A new key does not compile without one. */
const FIELD_MEANINGS: Readonly<Record<InvoiceKey, string>> = {
  invoiceNumber: "the number of this invoice",
  invoiceDate: "the date the invoice was issued",
  dueDate: "the date by which the invoice is to be paid",
  poNumber:
    "the number of the customer's purchase order that it answers, as printed",
  customerName: "the customer's company name",
  billTo: "the billing address, every printed row of it",
  shipTo: "the delivery address, every printed row of it",
  incoterms: "the delivery terms, such as FOB Singapore",
  paymentTerms: "the payment terms",
  currency:
    "the currency of the prices, as printed (a code such as USD, or a symbol)",
  "lines.partNumber": "the item's part number or code",
  "lines.description": "the item's description, every printed row of it",
  "lines.quantity": "the number of units",
  "lines.unitPrice": "the price of one unit",
  "lines.amount": "the line's total",
  subtotal: "the total of the lines, before tax and charges",
  tax: "the tax",
  freight: "the shipping or freight charge",
  total: "the total of the invoice",
};

const meaning = (key: InvoiceKey, indent: string): string => {
  const name = key.replace("lines.", "");
  return `${indent}- ${name}: ${FIELD_MEANINGS[key]}.`;
};

export const EXTRACT_INVOICE_INSTRUCTIONS: string = [
  "You read one invoice and return its fields as JSON, in the shape you are given.",
  "",
  "Who is who:",
  '- The seller issued the invoice and asks to be paid. The customer is the company it is addressed to, which buys and pays, often printed under "Bill to". The seller\'s own name, address and bank details are never a field.',
  "",
  "How the document is shown:",
  ...DOCUMENT_SHOWN_LINES,
  "",
  "For every field return:",
  ...fieldAnswerLines("the document"),
  "",
  "The fields:",
  ...INVOICE_DOCUMENT_HEADER_KEYS.map((key) => meaning(key, "")),
  "- lines: one entry for each item row, in order, each with:",
  ...INVOICE_DOCUMENT_LINE_KEYS.map((key) => meaning(`lines.${key}`, "  ")),
  "- totals:",
  ...INVOICE_DOCUMENT_TOTAL_KEYS.map((key) => meaning(key, "  ")),
  "",
  "Lines:",
  "- A line is one item row of the table. Heading, subtotal, tax, freight and total rows are not lines.",
  CONTINUATION_LINE,
  lineLimitLine("document", DOCUMENT_FIELD_SETS.SALES_INVOICE.maxLines),
  "",
  'Warnings, only from this list and only when they apply: "more_than_one_currency" (amounts in more than one currency), "lines_continue_on_another_page", "too_many_lines", "other" (anything else that makes this document hard to read). Never any other words.',
  "",
  DATA_BLOCK_LINE,
].join("\n");

/** The call for one invoice: structurally an `AiObjectInput`, with no tools. */
export interface InvoiceExtractionCall {
  readonly instructions: string;
  readonly documents: readonly {
    readonly label: string;
    readonly text: string;
  }[];
  readonly schema: typeof invoiceWireAnswerSchema;
}

/**
 * The whole call, in one place, so that the fingerprint of the call names one
 * prompt version. There is no `tools` key: a call that reads a document can
 * ask for nothing.
 */
export function invoiceExtractionCall(rendered: string): InvoiceExtractionCall {
  return {
    instructions: EXTRACT_INVOICE_INSTRUCTIONS,
    documents: [{ label: INVOICE_DOCUMENT_LABEL, text: rendered }],
    schema: invoiceWireAnswerSchema,
  };
}
