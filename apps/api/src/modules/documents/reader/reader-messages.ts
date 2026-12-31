import { z } from "zod";
import type { RawPage } from "../domain/text-layer.js";

/** What the reader may be asked to give up on, besides a refusal found in the file. */
export const READER_REFUSALS = [
  "active_content",
  "encrypted",
  "too_many_pages",
  "too_much_text",
  "too_large_unpacked",
  "unreadable",
] as const;
export type ReaderRefusal = (typeof READER_REFUSALS)[number];

/** Why a read ended without an answer: the process was ended or sent something it should not. */
export const READER_FAILURES = [
  "timed_out",
  "crashed",
  "bad_output",
  "reader_error",
] as const;
export type ReaderFailure = (typeof READER_FAILURES)[number];

/** The caps the child works to. All are counts; a file over one is refused, never cut. */
export interface ReaderLimits {
  readonly maxPages: number;
  readonly maxChars: number;
  readonly maxItemsPerPage: number;
  /** The most one Flate stream may unpack to, in bytes. */
  readonly maxStreamBytes: number;
  /** The most all Flate streams of the file together may unpack to, in bytes. */
  readonly maxUnpackedBytes: number;
  /** The most pixels one image may declare: pdf.js leaves a larger one out, and the page counts it as seen. */
  readonly maxImagePixels: number;
}

/**
 * Text out of a file. A font or a cell may say that a letter of it is the NUL
 * character. PostgreSQL stores no text with one, so it becomes the sign for a
 * character that cannot be read, and a person sees that a letter is missing.
 * One unit for one: whatever cites the text goes by its place in it.
 */
export const fileText = z
  .string()
  .transform((text) => text.replaceAll("\0", "\ufffd"));

const finite = z.number().refine(Number.isFinite);
const matrix = z.tuple([finite, finite, finite, finite, finite, finite]);

const itemSchema = z.object({
  text: fileText,
  transform: matrix,
  width: finite,
  ascent: finite,
  descent: finite,
  fill: z.string().nullable(),
  fills: z.array(z.string().max(32)).max(64),
  invisible: z.boolean(),
  unmatched: z.boolean(),
  firstSeq: z.int().min(0).nullable(),
  lastSeq: z.int().min(0).nullable(),
  glyphStretch: finite.min(1),
  glyphStep: finite.nullable(),
});

/** The most shapes one page may report: a page with more reports none, and none counts as a background. */
export const MAX_SHAPES_PER_PAGE = 4_000;

const shapeSchema = z.object({
  seq: z.int().min(0),
  box: z.tuple([finite, finite, finite, finite]),
  fill: z.string().max(32).nullable(),
  backing: z.boolean(),
});

const pageSchema = z.object({
  pageNo: z.int().min(1),
  width: finite,
  height: finite,
  rotation: z.int(),
  viewTransform: matrix,
  items: z.array(itemSchema),
  shapes: z.array(shapeSchema).max(MAX_SHAPES_PER_PAGE),
  /** The pictures painted on the page, and those pdf.js left out for their size or because they would not decode. */
  images: z.int().min(0),
});

/** The one message the child may send, checked before anything in it is used. */
export const readerResultSchema = z.discriminatedUnion("outcome", [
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
export type ReaderResultMessage = z.infer<typeof readerResultSchema>;

/** What a read comes to, as the job sees it. */
export type ReaderResult =
  | { readonly kind: "read"; readonly pages: readonly RawPage[] }
  | {
      readonly kind: "refused";
      readonly code: ReaderRefusal;
      /** What was found, in short words such as `javascript` and `embedded_file`. Never bytes from the file. */
      readonly findings: readonly string[];
    };
