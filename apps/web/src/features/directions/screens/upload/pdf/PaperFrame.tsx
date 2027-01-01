import {
  useLayoutEffect,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import type { PaperPage } from "./paper";
import { useScrolls } from "./useScrolls";
import { WHOLE, type Zoom } from "./zoom";
import "../upload.css";
import "./pdf.css";

/**
 * The frame that a page stands in. At 100 % the page fills it, and it scrolls
 * only beside the fields, where it is never taller than the screen. Zoomed, the
 * page grows and scrolls inside: the frame is as wide as before, so a phone
 * never scrolls sideways. While it scrolls it takes a tab stop, for the arrow
 * keys (WCAG 2.1.1), and a name. It has the page's own shape before anything is
 * drawn, so nothing moves when the drawing arrives, and its place keeps the room
 * of the tallest page, up to twice its width, so nothing moves when the page is
 * turned. Its edge is a ring, not a border: a border would sit inside the box that carries the aspect
 * ratio, and the canvas would show a pixel or two shorter than it was drawn.
 */
export function PaperFrame({
  frame,
  sheet,
  page,
  tallest,
  zoom,
  label,
  drawn,
  failure,
  cover,
  children,
}: {
  frame: RefObject<HTMLDivElement | null>;
  sheet: RefObject<HTMLDivElement | null>;
  page: PaperPage;
  /** How many times as tall as it is wide the tallest page of the paper is, or 0 for a paper of one page. */
  tallest: number;
  zoom: Zoom;
  /** What the frame is called while it scrolls. */
  label: string;
  drawn: boolean;
  /** Stands in place of a page that could not be drawn. The frame is hidden then and not taken away, so that its width is still watched when Try again draws. */
  failure: ReactNode;
  /** Stands over the frame while the page is drawn. */
  cover: ReactNode;
  children: ReactNode;
}) {
  const zoomed = zoom !== WHOLE;
  const overflows = useScrolls(frame, sheet);
  const scrolls = zoomed || overflows;
  // Set here and not in the markup, as in ScrollRegion: only what scrolls takes
  // a tab stop. Without one it can still hold the focus, which a click on the
  // paper gives it and a zoom back must not take away.
  useLayoutEffect(() => {
    frame.current?.setAttribute("tabindex", scrolls ? "0" : "-1");
  }, [frame, scrolls]);
  const aspectRatio = `${String(page.widthPt)} / ${String(page.heightPt)}`;
  return (
    <div className="dx-paper-room">
      <div
        className="dx-paper-place"
        data-zoomed={zoomed}
        style={{ "--tallest": tallest } as CSSProperties}
      >
        <div className="relative" hidden={failure !== null}>
          <div
            ref={frame}
            data-slot="page-frame"
            data-zoomed={zoomed}
            role={scrolls ? "region" : undefined}
            aria-label={scrolls ? label : undefined}
            className="dx-paper-frame ring-1 ring-border"
            style={{ aspectRatio }}
          >
            <div
              ref={sheet}
              data-slot="page-sheet"
              data-drawn={drawn}
              className="dx-pdf-sheet dx-paper relative overflow-hidden"
              style={{ aspectRatio, "--zoom": zoom } as CSSProperties}
            >
              {children}
            </div>
          </div>
          {cover}
        </div>
        {failure}
      </div>
    </div>
  );
}
