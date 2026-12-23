import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import type { LabelRow } from "./po-rule-words.js";
import {
  PAYMENT_BOX_CAPTIONS,
  PRICED_BASE,
  pricedCaptions,
  pricedKeptRows,
} from "./priced-rule-words.js";
import type { RuleVocabulary } from "./rule-vocabulary.js";

// The words the Mock AI reads a proforma invoice with (A-2, ADR 0096): the PO's
// tables kept to the PI's keys, plus the words only a PI has. The PI's own
// amount due now and balance take "balance due" from the PO's total.

const PI_ROWS: readonly LabelRow[] = [
  ...pricedKeptRows(["balance due"]),
  {
    target: "piNumber",
    labels: [
      "pi number",
      "pi no",
      "pi #",
      "proforma invoice number",
      "proforma invoice no",
      "proforma invoice #",
      "proforma number",
      "proforma no",
      "proforma #",
      "invoice no",
    ],
    loose: ["invoice no"],
  },
  {
    target: "piDate",
    labels: [
      "pi date",
      "proforma date",
      "proforma invoice date",
      "date of issue",
      "issue date",
    ],
    loose: [],
  },
  {
    target: "validUntil",
    labels: [
      "valid until",
      "valid till",
      "valid to",
      "validity",
      "offer valid until",
      "expiry date",
    ],
    loose: ["validity"],
  },
  {
    target: "amountDue",
    labels: [
      "amount due now",
      "due now",
      "deposit",
      "advance payment",
      "amount payable now",
      "payable now",
    ],
    loose: ["deposit"],
  },
  {
    target: "balanceDue",
    labels: [
      "balance before shipment",
      "balance payable",
      "balance due",
      "balance",
    ],
    loose: ["balance"],
  },
];

export const PI_VOCABULARY: RuleVocabulary = {
  labelRows: PI_ROWS,
  captions: pricedCaptions(PI_ROWS, PAYMENT_BOX_CAPTIONS),
  bareNumber: { labels: PRICED_BASE.bareNumberLabels, target: "piNumber" },
  bareDate: { labels: PRICED_BASE.bareDateLabels, target: "piDate" },
  headingWords: PRICED_BASE.headingWords,
  tableOwnKinds: PRICED_BASE.tableOwnKinds,
  tableEndTargets: [
    "subtotal",
    "tax",
    "freight",
    "total",
    "amountDue",
    "balanceDue",
  ],
  tableEndCaptions: PRICED_BASE.tableEndCaptions,
  lineCells: PRICED_BASE.lineCells,
  percentInLabel: true,
  itemIsDescription: true,
  maxLines: DOCUMENT_FIELD_SETS.PROFORMA_INVOICE.maxLines,
};
