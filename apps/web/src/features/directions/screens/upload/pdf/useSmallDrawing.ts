import { useEffect, useState, type RefObject } from "react";
import type { RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { canvasScale } from "./canvasScale";
import type { InTurn } from "./inTurn";
import type { PaperPage, PdfReady } from "./paper";

/** How wide a small page stands, in CSS pixels (`w-14` in SmallPage). */
export const SMALL_WIDTH = 56;

/**
 * Draws a page small, once, when its turn comes. True when it is drawn. A
 * failure is silent: the number under the empty page still turns to it, and
 * the page itself then says what is wrong.
 */
export function useSmallDrawing(
  canvas: RefObject<HTMLCanvasElement | null>,
  {
    pdf: ready,
    page,
    turns,
  }: { pdf: PdfReady | undefined; page: PaperPage; turns: InTurn },
): boolean {
  const [drawn, setDrawn] = useState(false);
  const { pageNo, widthPt, heightPt } = page;
  const pdf = ready?.pdf;
  const lib = ready?.lib;

  useEffect(() => {
    if (!pdf || !lib) return;
    const stop = new AbortController();
    const gone = () => stop.signal.aborted;
    let render: RenderTask | undefined;
    turns(async () => {
      const element = canvas.current;
      if (gone() || !element) return;
      const source = await pdf.getPage(pageNo);
      if (gone()) return;
      const viewport = source.getViewport({
        scale: canvasScale(
          SMALL_WIDTH,
          { widthPt, heightPt },
          window.devicePixelRatio,
        ),
      });
      element.width = Math.max(1, Math.floor(viewport.width));
      element.height = Math.max(1, Math.floor(viewport.height));
      render = lib.drawPage(source, element, viewport);
      await render.promise;
      source.cleanup();
      if (!gone()) setDrawn(true);
    });
    return () => {
      stop.abort();
      render?.cancel();
    };
  }, [canvas, pdf, lib, pageNo, widthPt, heightPt, turns]);

  return drawn;
}
