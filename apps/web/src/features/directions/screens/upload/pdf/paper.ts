import type { PdfDocumentState } from "./usePdfDocument";

/** One page of a paper: its number, and its shape in points. */
export interface PaperPage {
  readonly pageNo: number;
  readonly widthPt: number;
  readonly heightPt: number;
}

/** A PDF that pdf.js has opened. */
export type PdfReady = Extract<PdfDocumentState, { status: "ready" }>;

/** What a paper is drawn from: a PDF, which pdf.js draws page by page, or one photo or scan, which the browser draws. */
export type PaperFile =
  | {
      readonly kind: "pdf";
      readonly state: PdfDocumentState;
      readonly retry: () => void;
    }
  | {
      readonly kind: "picture";
      /** Undefined while they are on their way. */
      readonly bytes: ArrayBuffer | undefined;
      readonly mediaType: string;
    };

/** What a page holds, in words. */
export interface PageNote {
  readonly text: string;
  /** False for words that only describe the page to somebody who cannot see it. */
  readonly shown: boolean;
}

/** The window is wide enough for the small pages to stand beside the page (Tailwind's `lg`). */
export const BESIDE = "(min-width: 64rem)";
