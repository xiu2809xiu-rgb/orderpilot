import {
  DOCUMENT_FIELD_SETS,
  type ClassifiedDocumentType,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { readDate } from "./extraction/read-date.js";
import { readMoney } from "./extraction/read-number.js";

/** How a filed order number got there: the document made the order, or it was attached to one. */
export type FilingOrderLinkKind = "MADE_FROM" | "ATTACHED";

/** One stored field, as the filing sees it: only what decides a filed value. */
export interface FilingField {
  readonly key: string;
  readonly lineIndex: number | null;
  /** What the AI read. */
  readonly value: string | null;
  /** What a person stands behind, set only once they confirm or correct. */
  readonly finalValue: string | null;
  readonly reviewStatus: "PENDING" | "CONFIRMED" | "CORRECTED";
}

/** Everything a filing is computed from. Facts only: the record never reads a table. */
export interface FilingFacts {
  readonly documentId: string;
  readonly fileName: string;
  readonly storedById: string;
  readonly dedupeScope: string;
  /** The type the reader said, null while the document is unread. */
  readonly classifiedType: ClassifiedDocumentType | null;
  /** The type a person decided, null while it is a draft. */
  readonly decidedType: ClassifiedDocumentType | null;
  /** The type the stored fields were read as: it, and not the decided type, picks their key set. */
  readonly readAs: ReadableDocumentType | null;
  readonly fields: readonly FilingField[];
  /** Lines a person marked "Not a line". */
  readonly droppedLines: readonly number[];
  /** `Document.orderNo`: the order made from the document. */
  readonly madeOrderNo: string | null;
  /** The order the document is attached to, if any. */
  readonly attachedOrderNo: string | null;
  /** The vendor whose paper it is (#633), or null. The customer on it is Spectra, which would file it under our own name. */
  readonly vendorName: string | null;
}

/** The longest search text kept: the index serves a short label, never a page. */
export const FILING_SEARCH_TEXT_MAX = 600;

/** Letters and digits of any script stay; everything else, `_` and `%` included, goes. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]/gu;
const CURRENCY = /^[A-Z]{3}$/;

/**
 * The one search key of the filing: lower case, with everything but letters and
 * digits removed, so "PO-0042/A" and "po 0042 a" are the same key and no key
 * holds a LIKE wildcard. It is a search key and not the duplicate-order key of
 * the orders module, which keeps its own upper-case rule. Null when nothing is left.
 */
export function filingKey(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const key = value.toLowerCase().replace(NOT_LETTER_OR_DIGIT, "");
  return key === "" ? null : key;
}

const NUMBER_KEY: Readonly<Record<ReadableDocumentType, string | null>> = {
  CUSTOMER_PO: null,
  PROFORMA_INVOICE: "piNumber",
  SALES_INVOICE: "invoiceNumber",
  PACKING_LIST: "packingListNumber",
};

const DATE_KEY: Readonly<Record<ReadableDocumentType, string>> = {
  CUSTOMER_PO: "poDate",
  PROFORMA_INVOICE: "piDate",
  SALES_INVOICE: "invoiceDate",
  PACKING_LIST: "packingListDate",
};

/** A packing list has a quantity total and no money, so it files no amount. */
const HAS_AMOUNT: Readonly<Record<ReadableDocumentType, boolean>> = {
  CUSTOMER_PO: true,
  PROFORMA_INVOICE: true,
  SALES_INVOICE: true,
  PACKING_LIST: false,
};

function typeWord(type: ClassifiedDocumentType | null): string | null {
  return type === null ? null : type.toLowerCase().replaceAll("_", " ");
}

function decimalPlaces(amount: string): number {
  const at = amount.indexOf(".");
  return at === -1 ? 0 : amount.length - at - 1;
}

/**
 * What the cabinet files about one document: a read model computed from the
 * document's facts and never trusted on its own. The stored row is rebuilt from
 * the field rows, which stay the truth, by one writer in the transaction of
 * each change. A value comes from what a person confirmed or corrected, else
 * from what the AI read, and `valuesConfirmed` says which.
 */
export class DocumentFilingRecord {
  private constructor(
    readonly documentId: string,
    readonly docType: ClassifiedDocumentType | null,
    readonly typeDecided: boolean,
    readonly customerNo: string | null,
    readonly companyName: string | null,
    readonly poNo: string | null,
    readonly poKey: string | null,
    readonly documentNo: string | null,
    readonly documentNoKey: string | null,
    /** YYYY-MM-DD, one real calendar date, or null. */
    readonly documentDate: string | null,
    /** A decimal string with at most two decimals, or null. */
    readonly amount: string | null,
    readonly currency: string | null,
    readonly valuesConfirmed: boolean,
    readonly storedById: string,
    readonly dedupeScope: string,
    readonly orderNo: string | null,
    readonly orderLinkKind: FilingOrderLinkKind | null,
    readonly searchText: string,
    /** One entry per distinct part number, in line order. */
    readonly parts: readonly {
      readonly partNo: string;
      readonly partKey: string;
    }[],
  ) {}

  static of(facts: FilingFacts): DocumentFilingRecord {
    // A document that predates the type reader has fields and no type row: it
    // was only ever read as the type of its fields.
    const docType = facts.decidedType ?? facts.classifiedType ?? facts.readAs;
    const filed = filedValues(facts);

    const poNo = filed.header("poNumber");
    const numberKey = facts.readAs === null ? null : NUMBER_KEY[facts.readAs];
    const documentNo = numberKey === null ? null : filed.header(numberKey);
    const dateKey = facts.readAs === null ? null : DATE_KEY[facts.readAs];
    const printedDate = dateKey === null ? null : filed.header(dateKey);
    const readDateOf = printedDate === null ? null : readDate(printedDate);
    const hasAmount = facts.readAs !== null && HAS_AMOUNT[facts.readAs];
    const printedAmount = hasAmount ? filed.header("total") : null;
    const readAmount = printedAmount === null ? null : readMoney(printedAmount);
    const amount =
      readAmount?.ok === true && decimalPlaces(readAmount.value) <= 2
        ? readAmount.value
        : null;
    const printedCurrency = hasAmount ? filed.header("currency") : null;
    const orderNo = facts.madeOrderNo ?? facts.attachedOrderNo;
    const companyName = facts.vendorName ?? filed.header("customerName");
    const parts = partsOf(facts);

    return new DocumentFilingRecord(
      facts.documentId,
      docType,
      facts.decidedType !== null,
      // Only a PO reads a customer number, and only a person's final value
      // sets it: it keys the customer, and a draft must never do that.
      facts.readAs === "CUSTOMER_PO"
        ? filed.finalHeader("customerNumber")
        : null,
      companyName,
      poNo,
      filingKey(poNo),
      documentNo,
      filingKey(documentNo),
      readDateOf?.ok === true ? readDateOf.value : null,
      amount,
      printedCurrency !== null && CURRENCY.test(printedCurrency)
        ? printedCurrency
        : null,
      filed.allConfirmed(),
      facts.storedById,
      facts.dedupeScope,
      orderNo,
      facts.madeOrderNo !== null
        ? "MADE_FROM"
        : facts.attachedOrderNo !== null
          ? "ATTACHED"
          : null,
      searchTextOf([
        facts.fileName,
        companyName,
        poNo,
        documentNo,
        typeWord(docType),
        orderNo,
      ]),
      parts,
    );
  }
}

interface FiledValues {
  header(key: string): string | null;
  finalHeader(key: string): string | null;
  allConfirmed(): boolean;
}

/** The header and total fields of the type the fields were read as, with a person's value before the AI's. */
function filedValues(facts: FilingFacts): FiledValues {
  const readAs = facts.readAs;
  const keys: ReadonlySet<string> =
    readAs === null
      ? new Set()
      : new Set([
          ...DOCUMENT_FIELD_SETS[readAs].headerKeys,
          ...DOCUMENT_FIELD_SETS[readAs].totalKeys,
        ]);
  const byKey = new Map<string, FilingField>();
  for (const field of facts.fields) {
    if (field.lineIndex === null && keys.has(field.key)) {
      byKey.set(field.key, field);
    }
  }
  const valueOf = (field: FilingField | undefined): string | null => {
    if (field === undefined) return null;
    const text =
      field.reviewStatus === "PENDING" ? field.value : field.finalValue;
    const trimmed = text?.trim() ?? "";
    return trimmed === "" ? null : trimmed;
  };
  // Only the keys the filing uses count towards "confirmed": the others are
  // never filed, so a pending address must not make a PO number look unsure.
  const used = new Set<string>(["poNumber", "customerName", "customerNumber"]);
  if (readAs !== null) {
    const numberKey = NUMBER_KEY[readAs];
    if (numberKey !== null) used.add(numberKey);
    used.add(DATE_KEY[readAs]);
    if (HAS_AMOUNT[readAs]) {
      used.add("total");
      used.add("currency");
    }
  }
  return {
    header: (key) => valueOf(byKey.get(key)),
    finalHeader: (key) => {
      const field = byKey.get(key);
      return field === undefined || field.reviewStatus === "PENDING"
        ? null
        : valueOf(field);
    },
    allConfirmed: () => {
      let filed = 0;
      for (const key of used) {
        const field = byKey.get(key);
        if (valueOf(field) === null) continue;
        filed += 1;
        if (field?.reviewStatus === "PENDING") return false;
      }
      // No header field filed is nothing confirmed, not everything confirmed.
      return filed > 0;
    },
  };
}

function partsOf(
  facts: FilingFacts,
): readonly { readonly partNo: string; readonly partKey: string }[] {
  if (facts.readAs === null) return [];
  const cap = DOCUMENT_FIELD_SETS[facts.readAs].maxLines;
  const dropped = new Set(facts.droppedLines);
  const lines = facts.fields
    .filter(
      (field) =>
        field.key === "lines.partNumber" &&
        field.lineIndex !== null &&
        !dropped.has(field.lineIndex),
    )
    .sort((a, b) => (a.lineIndex ?? 0) - (b.lineIndex ?? 0));
  const seen = new Set<string>();
  const parts: { partNo: string; partKey: string }[] = [];
  for (const field of lines) {
    const partNo = (
      field.reviewStatus === "PENDING" ? field.value : field.finalValue
    )?.trim();
    const partKey = filingKey(partNo);
    if (partNo === undefined || partKey === null || seen.has(partKey)) continue;
    seen.add(partKey);
    parts.push({ partNo, partKey });
    if (parts.length === cap) break;
  }
  return parts;
}

/** Only labels: never an amount, a price or the text of a page. */
function searchTextOf(labels: readonly (string | null)[]): string {
  const text = labels
    .filter((label): label is string => label !== null && label.trim() !== "")
    .map((label) => label.trim())
    .join(" ")
    .toLowerCase();
  // Cut by character, as the CHECK counts (char_length), so a cut never splits
  // a character written as two UTF-16 units.
  const characters = Array.from(text);
  return characters.length > FILING_SEARCH_TEXT_MAX
    ? characters.slice(0, FILING_SEARCH_TEXT_MAX).join("")
    : text;
}
