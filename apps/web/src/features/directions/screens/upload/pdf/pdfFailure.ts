/** Where in the browser's own work a page failed: fetching pdf.js, opening the file, or drawing the page. */
export type PdfFailureKind = "viewer" | "open" | "draw";

/**
 * A failure inside this browser, as opposed to one of the API. pdf.js and the
 * browser say nothing a person can use ("Failed to fetch dynamically imported
 * module"), so the stage is kept to give the failure a reason in words. The
 * original error stays as the cause.
 */
export class PdfFailure extends Error {
  readonly kind: PdfFailureKind;

  constructor(kind: PdfFailureKind, cause: unknown) {
    super(`pdf.js failed to ${kind}`, { cause });
    this.name = "PdfFailure";
    this.kind = kind;
  }
}
