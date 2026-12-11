import { deferredModule } from "@/lib/deferred";
import type * as PdfJsModule from "./pdfjs";

/** The pdf.js module, as the page view uses it. Types only: the import below is the one that loads it. */
export type PdfJs = typeof PdfJsModule;

/**
 * pdf.js and its worker load the first time a page is drawn, and not before:
 * nothing of the first load names them (see "Module loaded on demand" in
 * docs/architecture/patterns.md). A failed fetch is tried again on the next
 * `load()`.
 */
export const pdfjsModule = deferredModule<PdfJs>(() => import("./pdfjs"));
