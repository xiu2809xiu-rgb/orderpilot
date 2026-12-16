import { useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery, REDUCED_MOTION } from "@/lib/useMediaQuery";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import { OutlineLayer } from "./OutlineLayer";
import { PageFailure } from "./PageFailure";
import type { PdfDocumentState } from "./usePdfDocument";
import { useDrawnPage } from "./useDrawnPage";
import { useStableWidth } from "./useStableWidth";
import "../upload.css";
import "./pdf.css";

/**
 * One page of the document, drawn by pdf.js on a canvas, with the outlines of
 * the text the server found laid over it once it is drawn. Under a scanned
 * page that a vision model read from its picture, the words say so instead,
 * and that each box is approximate, since the model placed it (ADR 0085). The
 * box takes the page's own shape from the server before pdf.js has loaded, so
 * nothing moves when the drawing arrives. On a failure the canvas is removed
 * (the box is hidden, not unmounted, so its width is still watched when Try
 * again draws).
 * The edge is a ring, not a border: a border would sit inside the box that
 * carries the aspect ratio, and the canvas would then show a pixel or two
 * shorter than the buffer drawn from the width.
 */
export function PageCanvas({
  name,
  page,
  state,
  onRetry,
  layer,
}: {
  name: string;
  page: DocumentsPages200DataPagesItem;
  state: PdfDocumentState;
  onRetry: () => void;
  /** Drawn over the page once it is drawn, as the outlines are. When there is one, only the outlines of hidden text stay. */
  layer?: ReactNode;
}) {
  const { t } = useTranslation("directions-intake");
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const describedBy = useId();
  const width = useStableWidth(box);
  const reduced = useMediaQuery(REDUCED_MOTION);
  const ready = state.status === "ready" ? state : undefined;
  const drawing = useDrawnPage(canvas, {
    pdf: ready?.pdf,
    lib: ready?.lib,
    pageNo: page.pageNo,
    size: page,
    width,
  });
  const failure =
    state.status === "failed"
      ? { error: state.error }
      : drawing.failed
        ? { error: drawing.error }
        : null;

  const hidden = page.segments.filter((segment) =>
    segment.flags.some((flag) => flag.flag === "hidden"),
  ).length;
  const found =
    page.segments.length === 0
      ? t("pageView.noText")
      : page.readBy === "MODEL"
        ? t("pageView.readByModel", { count: page.segments.length })
        : [
            t("pageView.found", { count: page.segments.length }),
            hidden > 0 ? t("pageView.foundHidden", { count: hidden }) : null,
          ]
            .filter(Boolean)
            .join(" ");

  return (
    <div className="flex flex-col gap-s1">
      <div
        ref={box}
        data-slot="page-sheet"
        data-drawn={drawing.drawn}
        className="dx-pdf-sheet relative w-full overflow-hidden ring-1 ring-border data-[failed=true]:hidden"
        data-failed={failure !== null}
        style={{
          aspectRatio: `${String(page.widthPt)} / ${String(page.heightPt)}`,
          borderRadius: "var(--radius-control)",
        }}
      >
        {failure ? null : (
          <canvas
            ref={canvas}
            // A canvas holds nothing assistive technology can read: role img with a label and a description names it.
            // eslint-disable-next-line jsx-a11y/no-interactive-element-to-noninteractive-role
            role="img"
            aria-label={t("pageView.canvasLabel", { page: page.pageNo, name })}
            aria-describedby={describedBy}
            data-drawn={drawing.drawn}
            data-fade={!reduced}
            className="dx-pdf-canvas absolute inset-0 size-full"
          />
        )}
        {drawing.drawn && !failure ? (
          <>
            <OutlineLayer
              segments={page.segments}
              onlyHidden={layer !== undefined}
            />
            {layer}
          </>
        ) : null}
        {drawing.drawn || failure ? null : (
          <div
            role="status"
            className="dx-pdf-skeleton dx-shimmer absolute inset-0 grid place-items-center"
          >
            <span className="fs-14">
              {t("pageView.drawing", { page: page.pageNo })}
            </span>
          </div>
        )}
      </div>
      {failure ? (
        <PageFailure error={failure.error} onRetry={onRetry} />
      ) : (
        <p id={describedBy} className="fs-14 text-muted-foreground">
          {found}
        </p>
      )}
    </div>
  );
}
