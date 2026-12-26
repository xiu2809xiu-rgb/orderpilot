import {
  BARE_DATE_LABELS,
  BARE_NUMBER_LABELS,
  CAPTIONS,
  HEADING_WORDS,
  LABEL_ROWS,
  TABLE_OWN_KINDS,
  type ColumnKind,
  type HeadingWord,
  type LabelRow,
  type LabelTarget,
} from "./po-rule-words.js";

// The words one type of document is read with (A-2, ADR 0096). The matcher,
// the item table and the finder take one, so a PI, an invoice and a packing
// list can be read by the same classes as a PO. The PO's vocabulary is today's
// tables, handed over unchanged: it is built first, with the PO as the only
// user, so that the PO's readings cannot move. Each other type's vocabulary is
// the PO's tables kept to its keys, with its own words added.

/** The cells a line of the item table is read into. */
export type LineCell =
  "part" | "description" | "quantity" | "unitPrice" | "amount";

/** A bare label ("No.", "Date") and the field it names when it stands with a value of its own. */
export interface BareLabels {
  readonly labels: readonly string[];
  readonly target: LabelTarget;
}

export interface RuleVocabulary {
  /** Labels of the header and totals fields, and the loose ones among them. */
  readonly labelRows: readonly LabelRow[];
  /** Words that label something that is not a field: what stands next to them is never a value. */
  readonly captions: readonly string[];
  /** "No." and "#": the type's own number. */
  readonly bareNumber: BareLabels;
  /** "Date": the type's own date. */
  readonly bareDate: BareLabels;
  readonly headingWords: readonly HeadingWord[];
  /** Heading kinds that make a row the heading of the item table: three of these, and it is. */
  readonly tableOwnKinds: readonly ColumnKind[];
  /** A row with a label of one of these ends the item table. */
  readonly tableEndTargets: readonly LabelTarget[];
  /** Captions (as the matcher reads them) that also end it: a packing list's carton and weight totals. */
  readonly tableEndCaptions: readonly string[];
  /** The cells a line is read into: the others stay empty. */
  readonly lineCells: readonly LineCell[];
  /**
   * A percentage in brackets after a label ("Due now (30%)", "Tax (7%)") is
   * part of the label, never its value. The PO's tables never had this rule, so
   * its readings stay as they were.
   */
  readonly percentInLabel: boolean;
  /**
   * A heading "Item" beside a column of its own for the line number names the
   * description (a PI's and an invoice's). The PO's tables never had this
   * rule, so its readings stay as they were.
   */
  readonly itemIsDescription: boolean;
  /** The most lines the type reads: past it the table answers no line and "too_many_lines". */
  readonly maxLines: number;
}

/** The PO's tables as they have always been. */
export const PO_VOCABULARY: RuleVocabulary = {
  labelRows: LABEL_ROWS,
  captions: CAPTIONS,
  bareNumber: { labels: BARE_NUMBER_LABELS, target: "poNumber" },
  bareDate: { labels: BARE_DATE_LABELS, target: "poDate" },
  headingWords: HEADING_WORDS,
  tableOwnKinds: TABLE_OWN_KINDS,
  tableEndTargets: ["subtotal", "tax", "freight", "total"],
  tableEndCaptions: [],
  lineCells: ["part", "description", "quantity", "unitPrice", "amount"],
  percentInLabel: false,
  itemIsDescription: false,
  maxLines: 40,
};
