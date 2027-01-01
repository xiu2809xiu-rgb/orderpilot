import { useEffect, useState, type RefObject } from "react";
import type {
  PDFDocumentProxy,
  RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { canvasScale } from "./canvasScale";
import { freeCanvas } from "./freeCanvas";
import type { InTurn } from "./inTurn";
import type { PaperPage, PdfReady } from "./paper";

/**
 * Draws a page small, once, when its turn comes, as wide as it stands then:
 * with a larger text size set in the browser it is larger. True when it is
 * drawn. A failure is silent: the number under the empty page still turns to it, and
 * the page itself then says what is wrong. The canvas gives its pixels back
 * when it is for another page or another document, so that it never shows the
 * old one, and when it goes.
 */
export function useSmallDrawing(
  canvas: RefObject<HTMLCanvasElement | null>,
  {
    pdf: ready,
    page,
    turns,
  }: { pdf: PdfReady | undefined; page: PaperPage; turns: InTurn },
): boolean {
  const [drawn, setDrawn] = useState<{
    pdf: PDFDocumentProxy;
    pageNo: number;
  } | null>(null);
  const { pageNo, widthPt, heightPt } = page;
  const pdf = ready?.pdf;
  const lib = ready?.lib;

  useEffect(() => {
    const element = canvas.current;
    if (!pdf || !lib || !element) return;
    const stop = new AbortController();
    const gone = () => stop.signal.aborted;
    let render: RenderTask | undefined;
    turns(async () => {
      if (gone()) return;
      const source = await pdf.getPage(pageNo);
      if (gone()) return;
      const viewport = source.getViewport({
        scale: canvasScale(
          element.offsetWidth,
          { widthPt, heightPt },
          window.devicePixelRatio,
        ),
      });
      element.width = Math.max(1, Math.floor(viewport.width));
      element.height = Math.max(1, Math.floor(viewport.height));
      render = lib.drawPage(source, element, viewport);
      await render.promise;
      source.cleanup();
      if (!gone()) setDrawn({ pdf, pageNo });
    });
    return () => {
      stop.abort();
      render?.cancel();
      freeCanvas(element);
    };
  }, [canvas, pdf, lib, pageNo, widthPt, heightPt, turns]);

  return drawn !== null && drawn.pdf === pdf && drawn.pageNo === pageNo;
}
