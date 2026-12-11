import { PdfSniffer, type SniffResult } from "./pdf-sniffer.js";

/** One kind of file the upload takes: how it is named, and how its bytes are checked. */
export interface AllowedDocumentType {
  /** The exact content type the caller must send. */
  readonly mediaType: string;
  /** The extension of the storage key. */
  readonly extension: string;
  readonly sniffer: { sniff(bytes: Buffer): SniffResult };
}

/**
 * The file types the upload takes. One row today, PDF: PNG, JPEG, XLSX and CSV
 * (CLAUDE.md, section 5) are added as rows here, each with a sniffer of its
 * own, and nothing else in the upload changes.
 */
export const ALLOWED_DOCUMENT_TYPES: readonly AllowedDocumentType[] = [
  { mediaType: "application/pdf", extension: "pdf", sniffer: new PdfSniffer() },
];

/** The row for a content type, matched exactly and without its parameters. */
export function allowedTypeFor(
  mediaType: string,
): AllowedDocumentType | undefined {
  return ALLOWED_DOCUMENT_TYPES.find((type) => type.mediaType === mediaType);
}
