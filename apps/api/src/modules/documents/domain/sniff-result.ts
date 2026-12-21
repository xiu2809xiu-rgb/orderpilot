import type { DocumentRefusal } from "@orderpilot/shared";

/**
 * What a sniffer says of a file's bytes: fine, or one refusal. The codes are
 * the ones a sniffer may give, so that a refusal that belongs to the body (a
 * wrong type, a limit) cannot be returned from here by mistake.
 */
export type SniffResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: Extract<
        DocumentRefusal,
        | "empty"
        | "not_pdf"
        | "cut_off"
        | "active_content"
        | "encrypted"
        | "not_png"
        | "not_jpeg"
        | "not_xlsx"
        | "not_csv"
        | "zip_bomb"
        | "macro"
        | "formula_in_csv"
      >;
      /** What was found, from a fixed list of short names. Never bytes from the file. */
      readonly matched?: string;
    };

/** A picture's side and its pixels together stay within what a vision model and a browser handle. */
export interface PictureCaps {
  readonly maxSide: number;
  readonly maxPixels: number;
}

export const PICTURE_CAPS: PictureCaps = {
  maxSide: 10_000,
  maxPixels: 50_000_000,
};

/** True when a picture of this size is within the caps. A side of 0 is not a picture. */
export function pictureFits(
  width: number,
  height: number,
  caps: PictureCaps,
): boolean {
  return (
    width > 0 &&
    height > 0 &&
    width <= caps.maxSide &&
    height <= caps.maxSide &&
    width * height <= caps.maxPixels
  );
}
