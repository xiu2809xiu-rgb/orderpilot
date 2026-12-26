import {
  DOCUMENT_FIELD_SETS,
  PACKING_LIST_DOCUMENT_HEADER_KEYS,
  PACKING_LIST_DOCUMENT_LINE_KEYS,
  PACKING_LIST_DOCUMENT_TOTAL_KEYS,
} from "@orderpilot/shared";
import {
  CONTINUATION_LINE,
  DATA_BLOCK_LINE,
  fieldAnswerLines,
  lineLimitLine,
} from "./field-prompt-lines.js";
import { packingListWireAnswerSchema } from "./packing-list-wire-schema.js";
import { DOCUMENT_SHOWN_LINES } from "./po-prompt.js";

// The call that reads a packing list (A-2, ADR 0096). It runs only after a
// person has decided the document's type, so it holds no "this is not a
// packing list" warning. The text sent is the PO call's own rendering, with its
// escape (ADR 0078, decision 2). Any word of the call changes the version: the
// fingerprint test pins the instructions, the document block and the schema.

export const EXTRACT_PACKING_LIST_FEATURE = "extract-packing-list";
/** Changes with any word of the call. */
export const EXTRACT_PACKING_LIST_PROMPT_VERSION = "extract-packing-list/1";
export const PACKING_LIST_DOCUMENT_LABEL = "document:packing-list";

/** What each field is, in the words the model reads. A new key does not compile without one. */
type PackingListKey =
  | (typeof PACKING_LIST_DOCUMENT_HEADER_KEYS)[number]
  | `lines.${(typeof PACKING_LIST_DOCUMENT_LINE_KEYS)[number]}`
  | (typeof PACKING_LIST_DOCUMENT_TOTAL_KEYS)[number];

const FIELD_MEANINGS: Readonly<Record<PackingListKey, string>> = {
  packingListNumber: "the number of this packing list",
  packingListDate: "the date of the packing list",
  poNumber:
    "the number of the customer's purchase order the goods were packed for, as printed",
  customerName: "the company the goods are packed for, the consignee",
  shipTo: "the delivery address, every printed row of it",
  "lines.partNumber": "the item's part number or code",
  "lines.description": "the item's description, every printed row of it",
  "lines.quantity": "the number of units packed",
  totalQuantity: "the total of the units packed",
};

const meaning = (key: PackingListKey, indent: string): string => {
  const name = key.replace("lines.", "");
  return `${indent}- ${name}: ${FIELD_MEANINGS[key]}.`;
};

export const EXTRACT_PACKING_LIST_INSTRUCTIONS: string = [
  "You read one packing list and return its fields as JSON, in the shape you are given.",
  "",
  "Who is who:",
  '- The shipper packed the goods. The customer is the company they are packed for, often printed under "Consignee" or "Ship to". The shipper\'s own name and address are never a field.',
  "",
  "How the document is shown:",
  ...DOCUMENT_SHOWN_LINES,
  "",
  "For every field return:",
  ...fieldAnswerLines("the document"),
  "",
  "The fields:",
  ...PACKING_LIST_DOCUMENT_HEADER_KEYS.map((key) => meaning(key, "")),
  "- lines: one entry for each item row, in order, each with:",
  ...PACKING_LIST_DOCUMENT_LINE_KEYS.map((key) =>
    meaning(`lines.${key}`, "  "),
  ),
  "- totals:",
  ...PACKING_LIST_DOCUMENT_TOTAL_KEYS.map((key) => meaning(key, "  ")),
  "",
  "Lines:",
  "- A line is one item row of the table. Heading and total rows are not lines. Cartons, packages and weights are not fields: never put their numbers in quantity.",
  CONTINUATION_LINE,
  lineLimitLine("document", DOCUMENT_FIELD_SETS.PACKING_LIST.maxLines),
  "",
  'Warnings, only from this list and only when they apply: "lines_continue_on_another_page", "too_many_lines", "other" (anything else that makes this document hard to read). Never any other words.',
  "",
  DATA_BLOCK_LINE,
].join("\n");

/** The call for one packing list: structurally an `AiObjectInput`, with no tools. */
export interface PackingListExtractionCall {
  readonly instructions: string;
  readonly documents: readonly {
    readonly label: string;
    readonly text: string;
  }[];
  readonly schema: typeof packingListWireAnswerSchema;
}

/**
 * The whole call, in one place, so that the fingerprint of the call names one
 * prompt version. There is no `tools` key: a call that reads a document can
 * ask for nothing.
 */
export function packingListExtractionCall(
  rendered: string,
): PackingListExtractionCall {
  return {
    instructions: EXTRACT_PACKING_LIST_INSTRUCTIONS,
    documents: [{ label: PACKING_LIST_DOCUMENT_LABEL, text: rendered }],
    schema: packingListWireAnswerSchema,
  };
}
