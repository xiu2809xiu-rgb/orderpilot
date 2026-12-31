import { DOCUMENT_SEARCH_MIN, type DocumentListRow } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { formatMoney } from "@/lib/format";

// What a row of the cabinet says about its document, in the words of the page.

/** What a document goes by: its own number once one was read, until then the name of its file. */
export function documentTitle(row: DocumentListRow): string {
  // The number of a PO is its PO number, and of any other paper a number of its own.
  const number = row.type === "CUSTOMER_PO" ? row.poNo : row.documentNo;
  return number ?? row.name;
}

/** "PO-4500123", "po 4500123", "P.O. 4500123" and "P/O 4500123", and not "Portland-12". */
const SAYS_PO = /^p[./]?o(?!\p{L})/iu;

/** What paper it is, and for which PO: "Proforma invoice for PO-4500123". Null while nobody has read it. */
export function documentType(
  t: TFunction,
  row: DocumentListRow,
): string | null {
  if (row.type === null) return null;
  const type = t(`documents:types.${row.type}`);
  if (row.type === "CUSTOMER_PO" || row.poNo === null) return type;
  const po = SAYS_PO.test(row.poNo) ? row.poNo : `PO ${row.poNo}`;
  return t("documents:typeForPo", { type, po });
}

/** The name and what it is on one line, for an export. */
export function documentInWords(t: TFunction, row: DocumentListRow): string {
  return [documentTitle(row), documentType(t, row)].filter(Boolean).join(", ");
}

/** Whether the AI alone stands behind what the row says. While it is still reading, the state says enough. */
export function onlyReadByAi(row: DocumentListRow): boolean {
  if (row.state === "confirmed" || row.state === "reading") return false;
  if (row.type === null) return false;
  if (!row.typeDecided) return true;
  const values = [
    row.company,
    row.poNo,
    row.documentNo,
    row.documentDate,
    row.amount,
  ];
  return !row.valuesConfirmed && values.some((value) => value !== null);
}

/** The amount with the currency on the paper, or null when there is none or the server kept it back. */
export function amountOf(row: DocumentListRow): string | null {
  const value = row.amount?.value ?? null;
  return value === null ? null : formatMoney(value, row.currency ?? "").trim();
}

/** A text without its blanks and marks: the search finds "scan-0031" by "#0031" and "scan 0031" too. */
const bare = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Why a search brought the document up: the part numbers it was found by, or
 * the name of its file, when a word that was typed stands nowhere else in the row.
 */
export function foundBy(
  t: TFunction,
  row: DocumentListRow,
  search: string,
): string | null {
  const { foundParts: parts } = row;
  if (parts.length > 0) {
    return t("documents:foundParts", {
      count: parts.length,
      parts: parts.join(", "),
    });
  }
  const shown = bare(
    [documentInWords(t, row), row.company, row.customerNo, row.orderNo].join(
      " ",
    ),
  );
  const name = bare(row.name);
  const said = search
    .split(/[\s#:;,]+/)
    .map(bare)
    .filter((word) => word.length >= DOCUMENT_SEARCH_MIN)
    .some((word) => name.includes(word) && !shown.includes(word));
  return said ? row.name : null;
}
