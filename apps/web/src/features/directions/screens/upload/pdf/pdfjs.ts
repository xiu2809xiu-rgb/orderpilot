import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import type {
  PageViewport,
  PDFDocumentLoadingTask,
  PDFPageProxy,
  RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

// The only file that imports pdf.js, so that nothing else can pull it into the
// first load or into the upload route's own chunk. Three fences hold it: the
// entry-chunk lint rule, the upload-pdfjs lint rule (no value import of this
// file or of pdfjs-dist from the upload folder) and the budget script. The
// worker is a file of this site, so the CSP stays as it is: no worker-src, no
// blob: and no 'wasm-unsafe-eval'. rendererSrc stays empty on purpose: pdf.js
// then draws on the page's own canvas, not in a second worker.
GlobalWorkerOptions.workerSrc = workerUrl;

/** What getDocument takes: a property it does not know is a compile error, not a silent no-op. */
type InitOptions = NonNullable<Parameters<typeof getDocument>[0]>;

/**
 * Every option pdf.js is given, bar the bytes. A test asserts this whole
 * object, so a changed or added option is a decision that shows in a diff.
 *
 * - Never `url`: the bytes come through the API client, which refreshes an
 *   expired sign-in and carries the trace id. The three `disable...` flags
 *   matter only for a URL, and keep a later switch to one from fetching quietly.
 * - No XFA, no WebAssembly (the CSP has no 'wasm-unsafe-eval', so a compile in
 *   the worker would be refused; JPEG 2000 and JBIG2 images are not drawn).
 * - No font, character map or colour profile files: in a browser pdf.js uses
 *   the system's fonts for every font that is not embedded, bar Symbol and
 *   ZapfDingbats. The ADR names the limits.
 * - There is no `isEvalSupported`: 6.5.438 has no eval path, so the version is
 *   the control (ADR 0077).
 */
export const PDF_OPTIONS = {
  enableXfa: false,
  useWasm: false,
  disableRange: true,
  disableStream: true,
  disableAutoFetch: true,
  useSystemFonts: true,
  disableFontFace: false,
  stopAtErrors: false,
  // 4,096 squared pixels: a larger embedded image is skipped, not decoded.
  maxImageSize: 16_777_216,
  verbosity: 0,
} as const satisfies Omit<InitOptions, "data">;

/**
 * Opens the bytes. pdf.js hands the buffer to its worker and detaches it, so it
 * is given a copy: the query keeps the original for the next opening.
 */
export function openDocument(bytes: ArrayBuffer): PDFDocumentLoadingTask {
  return getDocument({ ...PDF_OPTIONS, data: new Uint8Array(bytes).slice() });
}

/**
 * Draws one page on a canvas of its own size. Annotation appearances are not
 * drawn: a hostile file can paint misleading text with them. There is no text,
 * annotation or XFA layer, so the file's words never reach the page.
 */
export function drawPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  viewport: PageViewport,
): RenderTask {
  return page.render({
    canvas,
    viewport,
    annotationMode: AnnotationMode.DISABLE,
  });
}
