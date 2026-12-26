import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import {
  BARE_DATE_LABELS,
  BARE_NUMBER_LABELS,
  CAPTIONS,
  HEADING_WORDS,
  LABEL_ROWS,
  type ColumnKind,
  type HeadingWord,
  type LabelRow,
} from "./po-rule-words.js";
import type { RuleVocabulary } from "./rule-vocabulary.js";

// The words the Mock AI reads a packing list with (A-2, ADR 0096): the PO's
// tables kept to the packing list's keys, plus the words only a packing list
// has. The shared rows are written once, in po-rule-words.ts, and stay tested
// by the PO's tests. Each entry is here because packing lists from many
// companies use it, never because one demo file does.

/** The keys of the PO's rows that a packing list also has. */
const KEPT_TARGETS: readonly LabelRow["target"][] = [
  "poNumber",
  "customerName",
  "shipTo",
];

/** "consignee" is a loose label of the PO's ship-to, and on a packing list it is the customer. */
const CONSIGNEE = "consignee";

/** How a document that answers a customer's PO names it: "Your PO No." stands for the customer's own. */
const YOUR_PO_LABELS: readonly string[] = [
  "your po",
  "your po no",
  "your po number",
  "customer po",
  "your reference",
  "your ref",
];

const keptRows = (): readonly LabelRow[] =>
  LABEL_ROWS.filter((row) => KEPT_TARGETS.includes(row.target)).map((row) => {
    if (row.target === "shipTo") {
      return {
        ...row,
        labels: row.labels.filter((label) => label !== CONSIGNEE),
        loose: row.loose.filter((label) => label !== CONSIGNEE),
      };
    }
    if (row.target === "poNumber") {
      return { ...row, labels: [...row.labels, ...YOUR_PO_LABELS] };
    }
    if (row.target === "customerName") {
      return {
        ...row,
        labels: [...row.labels, CONSIGNEE],
        loose: [...row.loose, CONSIGNEE],
      };
    }
    return row;
  });

const PACKING_LIST_ROWS: readonly LabelRow[] = [
  ...keptRows(),
  {
    target: "packingListNumber",
    labels: [
      "packing list number",
      "packing list no",
      "packing list #",
      "pl no",
      "pl number",
      "pl #",
      "packing slip no",
      "packing slip number",
    ],
    loose: [],
  },
  {
    target: "packingListDate",
    labels: ["packing list date", "pl date", "packing slip date"],
    loose: [],
  },
  {
    target: "totalQuantity",
    labels: ["total quantity", "total qty", "total units", "total pcs"],
    loose: [],
  },
];

/**
 * What a packing list prints and does not read: the total of its cartons and
 * of its weights. A caption's value is never a field, and a row that starts
 * with one ends the item table.
 */
export const PACKING_LIST_TOTAL_CAPTIONS: readonly string[] = [
  "total cartons",
  "total ctns",
  "total packages",
  "total gross weight",
  "gross weight total",
  "total net weight",
  "total weight",
];

/** The PO's labels of the keys a packing list does not have: what stands next to them is never a value. */
const LEFT_OUT_LABELS: readonly string[] = LABEL_ROWS.filter(
  (row) => !KEPT_TARGETS.includes(row.target),
).flatMap((row) => row.labels);

const PACKING_LIST_CAPTIONS: readonly string[] = [
  ...CAPTIONS,
  ...LEFT_OUT_LABELS,
  ...PACKING_LIST_TOTAL_CAPTIONS,
];

const KEPT_HEADING_KINDS: readonly ColumnKind[] = [
  "part",
  "description",
  "quantity",
  "counter",
  "unit",
];

const own = (
  kind: ColumnKind,
  phrases: readonly string[],
): readonly HeadingWord[] =>
  phrases.map((phrase) => ({ kind, words: phrase.split(" "), loose: false }));

/**
 * Columns a packing list has that no check needs: they are known so that the
 * "Cartons" column beside "Qty" is never taken for the quantity (ADR 0096,
 * 1.3). Their words make one column of their own, read and dropped.
 */
const NEVER_READ_COLUMNS: readonly string[] = [
  "cartons",
  "ctns",
  "ctn",
  "packages",
  "pkgs",
  "gross kg",
  "gross weight",
  "gross wt",
  "g w",
  "gw",
  "kgs",
  "net weight",
  "nw",
];

const PACKING_LIST_HEADINGS: readonly HeadingWord[] = [
  ...HEADING_WORDS.filter((word) => KEPT_HEADING_KINDS.includes(word.kind)),
  ...own("quantity", [
    "quantity packed",
    "packed quantity",
    "qty packed",
    "packed qty",
  ]),
  ...own("other", NEVER_READ_COLUMNS),
].sort((a, b) => b.words.length - a.words.length);

export const PACKING_LIST_VOCABULARY: RuleVocabulary = {
  labelRows: PACKING_LIST_ROWS,
  captions: PACKING_LIST_CAPTIONS,
  bareNumber: { labels: BARE_NUMBER_LABELS, target: "packingListNumber" },
  bareDate: { labels: BARE_DATE_LABELS, target: "packingListDate" },
  headingWords: PACKING_LIST_HEADINGS,
  tableOwnKinds: ["part", "description", "quantity"],
  tableEndTargets: ["totalQuantity"],
  tableEndCaptions: PACKING_LIST_TOTAL_CAPTIONS,
  lineCells: ["part", "description", "quantity"],
  percentInLabel: false,
  itemIsDescription: false,
  maxLines: DOCUMENT_FIELD_SETS.PACKING_LIST.maxLines,
};
