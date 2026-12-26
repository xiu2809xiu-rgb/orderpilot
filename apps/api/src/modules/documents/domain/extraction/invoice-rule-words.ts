import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import type { LabelRow } from "./po-rule-words.js";
import {
  PAYMENT_BOX_CAPTIONS,
  PRICED_BASE,
  pricedCaptions,
  pricedKeptRows,
} from "./priced-rule-words.js";
import type { RuleVocabulary } from "./rule-vocabulary.js";

// The words the Mock AI reads an invoice with (A-2, ADR 0096): the PO's tables
// kept to the invoice's keys, plus the words only an invoice has. An invoice
// prints no due split, so "balance due" stays a label of its total. A real
// invoice often prints a bank box, so its captions own what stands under them.

const INVOICE_ROWS: readonly LabelRow[] = [
  ...pricedKeptRows(),
  {
    target: "invoiceNumber",
    labels: [
      "invoice number",
      "invoice no",
      "invoice #",
      "inv no",
      "inv number",
      "inv #",
      "tax invoice no",
      "tax invoice number",
      "commercial invoice no",
      "commercial invoice number",
    ],
    loose: [],
  },
  {
    target: "invoiceDate",
    labels: [
      "invoice date",
      "date of invoice",
      "inv date",
      "tax invoice date",
      "date of issue",
      "issue date",
    ],
    loose: [],
  },
  {
    target: "dueDate",
    labels: [
      "due date",
      "payment due",
      "payment due date",
      "payment due by",
      "due by",
      "pay by",
    ],
    loose: ["payment due"],
  },
];

export const INVOICE_VOCABULARY: RuleVocabulary = {
  labelRows: INVOICE_ROWS,
  captions: pricedCaptions(INVOICE_ROWS, PAYMENT_BOX_CAPTIONS),
  bareNumber: { labels: PRICED_BASE.bareNumberLabels, target: "invoiceNumber" },
  bareDate: { labels: PRICED_BASE.bareDateLabels, target: "invoiceDate" },
  headingWords: PRICED_BASE.headingWords,
  tableOwnKinds: PRICED_BASE.tableOwnKinds,
  tableEndTargets: ["subtotal", "tax", "freight", "total"],
  tableEndCaptions: PRICED_BASE.tableEndCaptions,
  lineCells: PRICED_BASE.lineCells,
  percentInLabel: true,
  itemIsDescription: true,
  maxLines: DOCUMENT_FIELD_SETS.SALES_INVOICE.maxLines,
};
