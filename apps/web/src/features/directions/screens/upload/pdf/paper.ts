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

/** Twice as tall as wide: more than any sheet of paper that an office prints on. */
const LONG = 2;

/**
 * How many times as tall as it is wide the tallest page is, for the room that
 * every page of the paper gets. 0 for one page: there is none to turn to. A
 * page as long as a till roll has its full height only while it is on the
 * screen, or every other page would stand over screens of nothing.
 */
export const tallestOf = (pages: readonly PaperPage[]): number =>
  pages.length > 1
    ? Math.min(
        LONG,
        Math.max(...pages.map(({ widthPt, heightPt }) => heightPt / widthPt)),
      )
    : 0;
