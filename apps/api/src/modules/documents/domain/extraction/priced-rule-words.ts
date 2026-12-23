import {
  BARE_DATE_LABELS,
  BARE_NUMBER_LABELS,
  CAPTIONS,
  HEADING_WORDS,
  LABEL_ROWS,
  TABLE_OWN_KINDS,
  type HeadingWord,
  type LabelRow,
  type LabelTarget,
} from "./po-rule-words.js";
import type { RuleVocabulary } from "./rule-vocabulary.js";

// What a proforma invoice and an invoice share in the words the Mock AI reads
// them with (A-2, ADR 0096): the PO's tables kept to the keys these types have,
// plus "your PO" for the customer's own number. Each type adds its own rows in
// pi-rule-words.ts and invoice-rule-words.ts. An entry is here because such
// papers from many companies use it, never because one demo file does.

/** The keys of the PO's rows that a PI and an invoice also have. */
const KEPT_TARGETS: readonly LabelTarget[] = [
  "poNumber",
  "customerName",
  "billTo",
  "shipTo",
  "incoterms",
  "paymentTerms",
  "currency",
  "subtotal",
  "tax",
  "freight",
  "total",
];

/** How a paper that answers a customer's PO names it: "Your PO No." stands for the customer's own. */
const YOUR_PO_LABELS: readonly string[] = [
  "your po",
  "your po no",
  "your po number",
  "customer po",
  "your reference",
  "your ref",
  "your order ref",
  "your order reference",
  "your order no",
  "your order number",
];

/** What a PI or an invoice often prints for its payment terms. "Delivery terms" is longer, so it stays the Incoterms. */
const BARE_TERMS = "terms";

/** Headings that begin with "terms" and label something else: a caption, so a bare "Terms" never reaches them. */
const TERMS_CAPTIONS: readonly string[] = [
  "terms conditions",
  "terms of sale",
  "terms of business",
  "terms of service",
  "terms of use",
];

/**
 * The PO's rows kept to a PI's and an invoice's keys. "balance due" leaves the
 * total's labels: on a PI it names the balance, and the PI adds it back there.
 * "due date" is left with the PO's required date, and the invoice labels it.
 */
export const pricedKeptRows = (
  without: readonly string[] = [],
): readonly LabelRow[] =>
  LABEL_ROWS.filter((row) => KEPT_TARGETS.includes(row.target)).map((row) => {
    const keep = (label: string) => !without.includes(label);
    const labels =
      row.target === "poNumber"
        ? [...row.labels, ...YOUR_PO_LABELS]
        : row.target === "paymentTerms"
          ? [...row.labels, BARE_TERMS]
          : row.labels;
    // A bare "Terms" is a common word, so what it labels is read as probable.
    const loose =
      row.target === "paymentTerms" ? [...row.loose, BARE_TERMS] : row.loose;
    return {
      ...row,
      labels: labels.filter(keep),
      loose: loose.filter(keep),
    };
  });

/** The PO's labels of the keys a PI and an invoice do not have, minus the words a type labels itself. */
export function pricedCaptions(
  rows: readonly LabelRow[],
  extra: readonly string[],
): readonly string[] {
  const labelled = new Set(rows.flatMap((row) => row.labels));
  const leftOut = LABEL_ROWS.filter(
    (row) => !KEPT_TARGETS.includes(row.target),
  ).flatMap((row) => row.labels);
  return [...CAPTIONS, ...leftOut, ...extra, ...TERMS_CAPTIONS].filter(
    (c) => !labelled.has(c),
  );
}

/** The payment box a PI prints, and the bank details in it: a caption's value is never a field (ADR 0096 decision 10). */
export const PAYMENT_BOX_CAPTIONS: readonly string[] = [
  "payment details",
  "beneficiary",
  "beneficiary name",
  "bank",
  "bank name",
  "account number",
  "account no",
  "swift code",
  "swift",
  "iban",
];

/** "Ref" heads a column of line numbers: with it, "Item" beside it is the description (itemIsDescription). */
const REF_HEADING: HeadingWord = {
  kind: "counter",
  words: ["ref"],
  loose: false,
};

export const PRICED_BASE = {
  headingWords: [...HEADING_WORDS, REF_HEADING].sort(
    (a, b) => b.words.length - a.words.length,
  ),
  tableOwnKinds: TABLE_OWN_KINDS,
  tableEndCaptions: [] as readonly string[],
  lineCells: [
    "part",
    "description",
    "quantity",
    "unitPrice",
    "amount",
  ] as RuleVocabulary["lineCells"],
  bareDateLabels: BARE_DATE_LABELS,
  bareNumberLabels: BARE_NUMBER_LABELS,
};
