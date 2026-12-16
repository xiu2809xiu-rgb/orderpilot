import { DOCUMENT_KINDS, type DocumentKind } from "@orderpilot/shared";
import { CsvSniffer } from "./csv-sniffer.js";
import { JpegSniffer } from "./jpeg-sniffer.js";
import { PdfSniffer } from "./pdf-sniffer.js";
import { PngSniffer } from "./png-sniffer.js";
import type { SniffResult } from "./sniff-result.js";
import { XlsxSniffer } from "./xlsx-sniffer.js";

/** One kind of file the upload takes: how it is named, and how its bytes are checked. */
export interface AllowedDocumentType {
  readonly kind: DocumentKind;
  /** The exact content type the caller must send. */
  readonly mediaType: string;
  /** The extension of the storage key. */
  readonly extension: string;
  /** Every extension a display name of this kind may carry, in lower case. */
  readonly extensions: readonly string[];
  readonly sniffer: { sniff(bytes: Buffer): SniffResult };
}

const SNIFFERS: Record<DocumentKind, AllowedDocumentType["sniffer"]> = {
  pdf: new PdfSniffer(),
  png: new PngSniffer(),
  jpeg: new JpegSniffer(),
  xlsx: new XlsxSniffer(),
  csv: new CsvSniffer(),
};

/**
 * The file types the upload takes (CLAUDE.md, section 5; ADR 0075 and 0082):
 * the five of the shared table, each with a sniffer of its own. A new kind is
 * a row in that table and a sniffer here, and nothing else in the upload changes.
 */
export const ALLOWED_DOCUMENT_TYPES: readonly AllowedDocumentType[] = (
  Object.keys(DOCUMENT_KINDS) as DocumentKind[]
).map((kind) => ({
  kind,
  mediaType: DOCUMENT_KINDS[kind].mediaType,
  extension: DOCUMENT_KINDS[kind].extensions[0],
  extensions: DOCUMENT_KINDS[kind].extensions,
  sniffer: SNIFFERS[kind],
}));

/** The row for a content type, matched exactly and without its parameters. */
export function allowedTypeFor(
  mediaType: string,
): AllowedDocumentType | undefined {
  return ALLOWED_DOCUMENT_TYPES.find((type) => type.mediaType === mediaType);
}

/** The kind of a stored object, from the extension its key was given at upload. */
export function kindOfObjectKey(key: string): DocumentKind | undefined {
  const extension = key.slice(key.lastIndexOf(".") + 1);
  return ALLOWED_DOCUMENT_TYPES.find((type) => type.extension === extension)
    ?.kind;
}
