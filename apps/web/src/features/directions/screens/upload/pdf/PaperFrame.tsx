import {
  useLayoutEffect,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import type { PaperPage } from "./paper";
import { WHOLE, type Zoom } from "./zoom";
import "../upload.css";
import "./pdf.css";

/**
 * The frame that a page stands in. At its whole width the page fills it and
 * nothing in it scrolls. Zoomed, the page grows and scrolls inside, so nothing
 * around it moves and a phone never scrolls sideways; the frame then takes a
 * tab stop, for the arrow keys (WCAG 2.1.1). It has the page's own shape before
 * anything is drawn, so nothing moves when the drawing arrives. Its edge is a
 * ring, not a border: a border would sit inside the box that carries the aspect
 * ratio, and the canvas would show a pixel or two shorter than it was drawn.
 */
export function PaperFrame({
  frame,
  sheet,
  page,
  zoom,
  label,
  drawn,
  hidden,
  cover,
  children,
}: {
  frame: RefObject<HTMLDivElement | null>;
  sheet: RefObject<HTMLDivElement | null>;
  page: PaperPage;
  zoom: Zoom;
  /** What the frame is called while it scrolls. */
  label: string;
  drawn: boolean;
  /** Hidden and not taken away when the page could not be drawn, so that its width is still watched when Try again draws. */
  hidden: boolean;
  /** Stands over the frame while the page is drawn. */
  cover: ReactNode;
  children: ReactNode;
}) {
  const zoomed = zoom !== WHOLE;
  // Set here and not in the markup, as in ScrollRegion: only what scrolls takes
  // a tab stop. At its whole width it can still hold the focus, which a click on
  // the paper gives it and a zoom back must not take away.
  useLayoutEffect(() => {
    frame.current?.setAttribute("tabindex", zoomed ? "0" : "-1");
  }, [frame, zoomed]);
  const aspectRatio = `${String(page.widthPt)} / ${String(page.heightPt)}`;
  return (
    <div className="dx-paper-room relative" hidden={hidden}>
      <div
        ref={frame}
        data-slot="page-frame"
        data-zoomed={zoomed}
        role={zoomed ? "region" : undefined}
        aria-label={zoomed ? label : undefined}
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
  );
}
