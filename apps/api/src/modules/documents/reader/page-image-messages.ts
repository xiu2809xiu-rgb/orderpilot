import { z } from "zod";

/** The caps the picture child works to. All are counts; a picture over one is refused, never cut. */
export interface PageImageCaps {
  /** The model tier's limits: the edge in pixels and the visual tokens. */
  readonly maxEdge: number;
  readonly maxTokens: number;
  /** Our own cap on the long edge, never above the tier's. */
  readonly longEdge: number;
  readonly maxMegapixels: number;
  /** The most bytes the picture sent to the model may be. */
  readonly maxBytes: number;
}

/** The limits a PDF page is read under: the reader's own, so that no file is opened here that it would refuse. */
export interface PageImagePdfLimits {
  readonly maxPages: number;
  readonly maxStreamBytes: number;
  readonly maxUnpackedBytes: number;
  /** The most pixels one image may declare: a larger one is refused, never decoded. */
  readonly maxImagePixels: number;
}

/**
 * Why a picture was given up on. `image_too_large` is the cap, `unreadable` a
 * file that will not decode. The rest are the PDF reader's refusals, found by
 * the same checks before a page is drawn.
 */
export const PAGE_IMAGE_REFUSALS = [
  "image_too_large",
  "unreadable",
  "active_content",
  "encrypted",
  "too_many_pages",
  "too_large_unpacked",
] as const;

/** The one message the child may send, checked before anything in it is used. */
export const pageImageResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    type: z.literal("result"),
    outcome: z.literal("image"),
    mediaType: z.literal("image/jpeg"),
    width: z.int().min(1),
    height: z.int().min(1),
    /** The size of the original after the turn, before scaling. */
    sourceWidth: z.int().min(1),
    sourceHeight: z.int().min(1),
    orientation: z.int().min(1).max(8),
    bytes: z.instanceof(Uint8Array),
  }),
  z.object({
    type: z.literal("result"),
    outcome: z.literal("refused"),
    code: z.enum(PAGE_IMAGE_REFUSALS),
    findings: z.array(z.string().max(40)).max(32).optional(),
  }),
  z.object({
    type: z.literal("result"),
    outcome: z.literal("error"),
    code: z.enum(["bad_request", "reader_error"]),
  }),
]);

/** A page picture as the vision job sees it: what is sent, and how it relates to the original. */
export interface PageImage {
  readonly mediaType: "image/jpeg";
  readonly width: number;
  readonly height: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly bytes: Uint8Array;
}

export type PageImageResult =
  | { readonly kind: "image"; readonly image: PageImage }
  | {
      readonly kind: "refused";
      readonly code: (typeof PAGE_IMAGE_REFUSALS)[number];
      /** What the PDF checks found, in short words. Never bytes from the file. */
      readonly findings: readonly string[];
    };
