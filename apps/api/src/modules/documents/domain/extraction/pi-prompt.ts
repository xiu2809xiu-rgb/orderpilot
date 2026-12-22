import {
  DOCUMENT_FIELD_SETS,
  PI_DOCUMENT_HEADER_KEYS,
  PI_DOCUMENT_LINE_KEYS,
  PI_DOCUMENT_TOTAL_KEYS,
} from "@orderpilot/shared";
import {
  CONTINUATION_LINE,
  DATA_BLOCK_LINE,
  fieldAnswerLines,
  lineLimitLine,
} from "./field-prompt-lines.js";
import { piWireAnswerSchema } from "./pi-wire-schema.js";
import { DOCUMENT_SHOWN_LINES } from "./po-prompt.js";

// The call that reads a proforma invoice (A-2, ADR 0096). It runs only after a
// person has decided the document's type, so it holds no "this is not a PI"
// warning. It names the seller and the customer by role, never Spectra, so a
// vendor's paper reads the same way (ADR 0095, decision 1). The bank details a
// PI prints are never a field: the prompt says so and the schema has no key
// for them. The text sent is the PO call's own rendering, with its escape (ADR
// 0078, decision 2). Any word of the call changes the version.

export const EXTRACT_PI_FEATURE = "extract-pi";
/** Changes with any word of the call. */
export const EXTRACT_PI_PROMPT_VERSION = "extract-pi/1";
export const PI_DOCUMENT_LABEL = "document:pi";

type PiKey =
  | (typeof PI_DOCUMENT_HEADER_KEYS)[number]
  | `lines.${(typeof PI_DOCUMENT_LINE_KEYS)[number]}`
  | (typeof PI_DOCUMENT_TOTAL_KEYS)[number];

/** What each field is, in the words the model reads. A new key does not compile without one. */
const FIELD_MEANINGS: Readonly<Record<PiKey, string>> = {
  piNumber: "the number of this proforma invoice",
  piDate: "the date the proforma invoice was issued",
  validUntil: "the date until which it is valid",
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
  total:
    "the total of the proforma invoice. If only one total is printed, it is this one, and amountDue and balanceDue are not found",
  amountDue:
    "the part of the total to pay now, such as a deposit, printed apart from the total",
  balanceDue:
    "the balance left to pay after that part, printed apart from the total",
};

const meaning = (key: PiKey, indent: string): string => {
  const name = key.replace("lines.", "");
  return `${indent}- ${name}: ${FIELD_MEANINGS[key]}.`;
};

export const EXTRACT_PI_INSTRUCTIONS: string = [
  "You read one proforma invoice (PI) and return its fields as JSON, in the shape you are given.",
  "",
  "Who is who:",
  '- The seller issued the proforma invoice and asks to be paid. The customer is the company it is addressed to, which buys and pays, often printed under "Bill to". The seller\'s own name, address and bank details are never a field.',
  "",
  "How the document is shown:",
  ...DOCUMENT_SHOWN_LINES,
  "",
  "For every field return:",
  ...fieldAnswerLines("the document"),
  "",
  "The fields:",
  ...PI_DOCUMENT_HEADER_KEYS.map((key) => meaning(key, "")),
  "- lines: one entry for each item row, in order, each with:",
  ...PI_DOCUMENT_LINE_KEYS.map((key) => meaning(`lines.${key}`, "  ")),
  "- totals:",
  ...PI_DOCUMENT_TOTAL_KEYS.map((key) => meaning(key, "  ")),
  "",
  "Lines:",
  "- A line is one item row of the table. Heading, subtotal, tax, freight and total rows are not lines.",
  CONTINUATION_LINE,
  lineLimitLine("document", DOCUMENT_FIELD_SETS.PROFORMA_INVOICE.maxLines),
  "",
  'Warnings, only from this list and only when they apply: "more_than_one_currency" (amounts in more than one currency), "lines_continue_on_another_page", "too_many_lines", "other" (anything else that makes this document hard to read). Never any other words.',
  "",
  DATA_BLOCK_LINE,
].join("\n");

/** The call for one proforma invoice: structurally an `AiObjectInput`, with no tools. */
export interface PiExtractionCall {
  readonly instructions: string;
  readonly documents: readonly {
    readonly label: string;
    readonly text: string;
  }[];
  readonly schema: typeof piWireAnswerSchema;
}

/**
 * The whole call, in one place, so that the fingerprint of the call names one
 * prompt version. There is no `tools` key: a call that reads a document can
 * ask for nothing.
 */
export function piExtractionCall(rendered: string): PiExtractionCall {
  return {
    instructions: EXTRACT_PI_INSTRUCTIONS,
    documents: [{ label: PI_DOCUMENT_LABEL, text: rendered }],
    schema: piWireAnswerSchema,
  };
}
