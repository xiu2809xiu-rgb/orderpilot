import {
  DOCUMENT_FIELD_GROUPS,
  PACKING_LIST_DOCUMENT_TOTAL_KEYS,
  PI_DOCUMENT_TOTAL_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
  type DocumentFieldGroup,
  type DocumentFieldKey,
  type DocumentFieldSet,
  type DocumentValueKind,
} from "@orderpilot/shared";

/** Keys printed once, on one row: a value read across two rows is a misreading. */
export const SINGLE_ROW_KEYS: ReadonlySet<DocumentFieldKey> = new Set([
  "poNumber",
  "piNumber",
  "invoiceNumber",
  "packingListNumber",
  "customerNumber",
  "lines.partNumber",
  "incoterms",
  "buyerContact",
]);

/** A number, a date or a currency comes from one piece of text, never from two put together. */
export const ONE_PIECE_KINDS: ReadonlySet<DocumentValueKind> = new Set([
  "date",
  "money",
  "quantity",
  "currency",
]);

/** A key is in one group in every set, so a key's group is a function of the key alone. */
const TOTAL_KEYS: readonly string[] = [
  ...PO_DOCUMENT_TOTAL_KEYS,
  ...PI_DOCUMENT_TOTAL_KEYS,
  ...PACKING_LIST_DOCUMENT_TOTAL_KEYS,
];

export function groupOf(key: DocumentFieldKey): DocumentFieldGroup {
  if (key.startsWith("lines.")) return DOCUMENT_FIELD_GROUPS[1];
  return TOTAL_KEYS.includes(key)
    ? DOCUMENT_FIELD_GROUPS[2]
    : DOCUMENT_FIELD_GROUPS[0];
}

const LINE_BASE = 1_000;
const LINE_STEP = 10;
const TOTAL_BASE = 1_000_000;

/** Where a field comes in the order a person reads a document: the header, each line by index, then the totals. */
export function readingRank(
  set: DocumentFieldSet,
  key: DocumentFieldKey,
  lineIndex: number | null,
): number {
  const group = groupOf(key);
  if (group === "lines") {
    const at = set.lineFieldKeys.indexOf(key);
    return LINE_BASE + (lineIndex ?? 0) * LINE_STEP + at;
  }
  if (group === "totals") return TOTAL_BASE + set.totalKeys.indexOf(key);
  return set.headerKeys.indexOf(key);
}

/** What the order of a review needs to know of a field. */
export interface OrderFacts {
  readonly key: DocumentFieldKey;
  readonly lineIndex: number | null;
  readonly required: boolean;
  readonly value: string | null;
  readonly confidence: number;
  readonly uncertain: boolean;
}

/** 0 for a required field with no value, 1 for an uncertain one, 2 for the rest. */
function tierOf(field: OrderFacts): 0 | 1 | 2 {
  if (field.required && field.value === null) return 0;
  return field.uncertain ? 1 : 2;
}

/**
 * The order a person reviews in: what must be entered first, then what is
 * uncertain from the lowest confidence up, then the rest. Ties go in the
 * set's reading order, so the page is the same every time.
 */
export function reviewOrder(
  set: DocumentFieldSet,
): (a: OrderFacts, b: OrderFacts) => number {
  return (a, b) => {
    const tier = tierOf(a) - tierOf(b);
    if (tier !== 0) return tier;
    if (tierOf(a) === 1 && a.confidence !== b.confidence) {
      return a.confidence - b.confidence;
    }
    return (
      readingRank(set, a.key, a.lineIndex) -
      readingRank(set, b.key, b.lineIndex)
    );
  };
}
