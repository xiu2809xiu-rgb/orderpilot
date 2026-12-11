import { useEffect, useState, type RefObject } from "react";
import type {
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { canvasScale } from "./canvasScale";
import { PdfFailure } from "./pdfFailure";
import type { PdfJs } from "./pdfjsModule";

/** What one drawing was for: the same document, page and width, or it is not the one on screen. */
interface Settled {
  readonly pdf: PDFDocumentProxy;
  readonly pageNo: number;
  readonly width: number;
  readonly error: unknown;
  readonly failed: boolean;
}

interface Target {
  readonly pdf: PDFDocumentProxy | undefined;
  readonly lib: PdfJs | undefined;
  readonly pageNo: number;
  /** The page's size in points, from the server, which is also the shape of the box. */
  readonly size: { widthPt: number; heightPt: number };
  /** The width of the box in CSS pixels, once settled. */
  readonly width: number | null;
}

/**
 * Draws one page of an opened document on a canvas, at the pixel density of
 * the screen (two at most). `drawn` is true only for the page, document and
 * width that are on screen now, so a page change or a new document hides what
 * hangs on the old drawing in the same render, never one render later. A
 * drawing still running is cancelled when the page or the width changes, and
 * when the view goes.
 */
export function useDrawnPage(
  canvas: RefObject<HTMLCanvasElement | null>,
  { pdf, lib, pageNo, size, width }: Target,
) {
  const [settled, setSettled] = useState<Settled | null>(null);
  const { widthPt, heightPt } = size;

  useEffect(() => {
    const element = canvas.current;
    if (!pdf || !lib || !element || width === null) return;
    // A function, not a flag: TypeScript takes a `let` or a checked property for always false across the awaits.
    const stop = new AbortController();
    const gone = () => stop.signal.aborted;
    let render: RenderTask | undefined;
    let page: PDFPageProxy | undefined;
    const done = (error: unknown, failed: boolean) => {
      if (!gone()) setSettled({ pdf, pageNo, width, error, failed });
    };
    void (async () => {
      try {
        page = await pdf.getPage(pageNo);
        if (gone()) return;
        const scale = canvasScale(
          width,
          { widthPt, heightPt },
          window.devicePixelRatio,
        );
        const viewport = page.getViewport({ scale });
        // Setting the size clears the canvas, so a redraw never lays one page over another.
        // The epsilon keeps 960.0000000000001 / 959.9999999999999 from changing a pixel.
        element.width = Math.max(1, Math.floor(viewport.width + 1e-6));
        element.height = Math.max(1, Math.floor(viewport.height + 1e-6));
        render = lib.drawPage(page, element, viewport);
        await render.promise;
        if (gone()) return;
        page.cleanup();
        done(undefined, false);
      } catch (error) {
        // A cancelled drawing rejects too, after `gone` is set: that is not a failure.
        done(new PdfFailure("draw", error), true);
      }
    })();
    return () => {
      stop.abort();
      render?.cancel();
    };
  }, [canvas, pdf, lib, pageNo, widthPt, heightPt, width]);

  const matches =
    settled !== null &&
    settled.pdf === pdf &&
    settled.pageNo === pageNo &&
    settled.width === width;
  // Dropped while rendering, not in an effect: a drawing of page 1 must not
  // count again if the person goes to page 2 and back before page 2 is drawn.
  if (settled !== null && !matches) setSettled(null);
  const current = matches ? settled : null;
  return {
    drawn: current !== null && !current.failed,
    failed: current?.failed === true,
    error: current?.error,
  };
}
