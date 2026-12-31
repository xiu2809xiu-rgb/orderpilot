import type { AuditPackScope, DocumentType } from "@orderpilot/shared";

/** A kind of paper in the app's own words, for somebody who reads a pack without the app. */
const PAPER_WORDS: Readonly<Record<DocumentType, string>> = {
  CUSTOMER_PO: "Customer PO",
  PROFORMA_INVOICE: "Proforma invoice",
  VENDOR_PI: "Vendor PI",
  VENDOR_INVOICE: "Vendor invoice",
  SALES_INVOICE: "Sales invoice",
  CREDIT_NOTE: "Credit note",
  PACKING_LIST: "Packing list",
  DELIVERY_ORDER: "Delivery order",
  AWB: "Air waybill",
  BILL_OF_LADING: "Bill of lading",
  IMPORT_PERMIT: "Import permit",
  PAYMENT_ADVICE: "Payment advice",
  SPR_FORM: "SPR form",
  OTHER: "Other document",
};

export function paperWords(type: DocumentType | null): string {
  return type === null ? "Document" : PAPER_WORDS[type];
}

/** The index stands beside the folders of the orders. */
export const INDEX_NAME = "Index.pdf";

/** The folder of the papers that hang on no order of the pack. */
export const LOOSE_FOLDER = "Other papers";

const LONGEST_NUMBER = 40;

/**
 * A printed number as every file system takes it. It comes from a document, so
 * it can hold anything: a slash would open a folder, and a character that turns
 * the writing direction would hide the real end of the name.
 */
function plain(number: string): string {
  const cleaned = number
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, "-")
    .replace(/\s+/g, " ");
  // By characters, not by units: a cut in the middle of one leaves half of it.
  return Array.from(cleaned)
    .slice(0, LONGEST_NUMBER)
    .join("")
    .replace(/^[ .-]+|[ .-]+$/g, "");
}

/**
 * Names the files of one folder. They are numbered as they come, so they list
 * in that order anywhere, and no two can have one name.
 */
export class PackFolder {
  private count = 0;

  /** "02 Proforma invoice PI-20261203-0001.pdf". The name the file was uploaded under is never used. */
  next(
    type: DocumentType | null,
    number: string | null,
    extension: string,
  ): string {
    this.count += 1;
    const words = [
      String(this.count).padStart(2, "0"),
      paperWords(type),
      number === null ? "" : plain(number),
    ];
    return `${words.filter((word) => word !== "").join(" ")}.${extension}`;
  }
}

/** The name the pack itself is saved under. The scope's value holds letters, digits and hyphens only. */
export function packFileName({ value }: AuditPackScope): string {
  return `audit-pack-${value}.zip`;
}
