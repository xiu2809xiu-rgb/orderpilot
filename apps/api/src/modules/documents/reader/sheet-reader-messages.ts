import { z } from "zod";
import type { RawGridPage } from "../domain/grid-layer.js";
import { fileText, READER_REFUSALS } from "./reader-messages.js";

/** The caps the spreadsheet child works to. All are counts; a file over one is refused, never cut. */
export interface SheetReaderLimits {
  /** The most sheets. */
  readonly maxPages: number;
  readonly maxChars: number;
  /** The most rows with a cell, in one sheet. */
  readonly maxRows: number;
  /** The most cells, in all sheets. */
  readonly maxCells: number;
  /** The most all entries of a workbook may really unpack to, in bytes. */
  readonly maxUnpackedBytes: number;
}

const cellSchema = z.object({
  row: z.int().min(0),
  col: z.int().min(0),
  text: fileText,
  hidden: z.boolean(),
});

const pageSchema = z.object({
  pageNo: z.int().min(1),
  rows: z.int().min(0),
  columns: z.int().min(0),
  cells: z.array(cellSchema),
});

/** The one message the child may send, checked before anything in it is used. */
export const sheetResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    type: z.literal("result"),
    outcome: z.literal("read"),
    pages: z.array(pageSchema),
  }),
  z.object({
    type: z.literal("result"),
    outcome: z.literal("refused"),
    code: z.enum(READER_REFUSALS),
    findings: z.array(z.string().max(40)).max(32),
  }),
  z.object({
    type: z.literal("result"),
    outcome: z.literal("error"),
    code: z.enum(["bad_request", "reader_error"]),
  }),
]);

/** What a spreadsheet read comes to, as the job sees it. */
export type SheetReadResult =
  | { readonly kind: "read"; readonly pages: readonly RawGridPage[] }
  | {
      readonly kind: "refused";
      readonly code: (typeof READER_REFUSALS)[number];
    };
