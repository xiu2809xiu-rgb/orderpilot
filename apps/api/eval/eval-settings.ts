import type { ReaderSettings } from "../src/modules/documents/reader/pdf-reader-process.js";

/** The reader's caps as the API's own tests set them, kept in one place for the harness. */
export const READER_SETTINGS: ReaderSettings = {
  maxPages: 20,
  maxChars: 200_000,
  maxItemsPerPage: 5_000,
  maxStreamBytes: 8 * 1_048_576,
  maxUnpackedBytes: 32 * 1_048_576,
  maxImagePixels: 24_000_000,
  timeoutMs: 20_000,
  heapMb: 256,
};
