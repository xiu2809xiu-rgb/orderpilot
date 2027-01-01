import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { bringTopBack } from "./bringTopBack";
import { PageCanvas } from "./PageCanvas";
import { PageControls } from "./PageControls";
import { PageFailure } from "./PageFailure";
import { PageRail } from "./PageRail";
import {
  BESIDE,
  type PageNote,
  type PaperFile,
  type PaperPage,
  type PdfReady,
} from "./paper";
import { PaperFrame } from "./PaperFrame";
import { PictureCanvas } from "./PictureCanvas";
import { useDrawnPage } from "./useDrawnPage";
import { useStableWidth } from "./useStableWidth";
import { useZoom } from "./useZoom";
import { ZoomControls } from "./ZoomControls";

/**
 * A paper whose pages are known: the row of the page and its zoom, the page in
 * its frame, and the small pages when there are two or more. Everything that
 * is laid over the page is a share of its size, so it grows with it by itself.
 */
export function PaperBody({
  viewer,
  name,
  pages,
  page,
  onPage,
  file,
  layer,
  note,
}: {
  viewer: RefObject<HTMLElement | null>;
  name: string;
  pages: readonly PaperPage[];
  /** The one on the screen. */
  page: PaperPage;
  onPage: (page: number) => void;
  file: PaperFile;
  layer: ReactNode;
  note: PageNote;
}) {
  const { t } = useTranslation("directions-intake");
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const noteId = useId();
  const beside = useMediaQuery(BESIDE);
  const width = useStableWidth(sheet);
  const { pageNo } = page;
  const ready =
    file.kind === "pdf" && file.state.status === "ready"
      ? file.state
      : undefined;
  const drawing = useDrawnPage(canvas, {
    pdf: ready?.pdf,
    lib: ready?.lib,
    pageNo,
    size: page,
    width,
    keep: true,
  });
  const failure =
    file.kind === "pdf" && file.state.status === "failed"
      ? { error: file.state.error }
      : drawing.failed
        ? { error: drawing.error }
        : null;
  const drawn =
    file.kind === "picture" ? file.bytes !== undefined : drawing.drawn;
  const { zoom, move } = useZoom({
    viewer,
    frame,
    sheet,
    off: failure !== null,
  });

  // The small pages wait until a page of this document stands on the screen: that one goes first.
  const [started, setStarted] = useState<PdfReady>();
  if (ready && drawing.drawn && started !== ready) setStarted(ready);

  // Another page starts at its top. How far to the side a person looks stays.
  useLayoutEffect(() => {
    if (frame.current) frame.current.scrollTop = 0;
  }, [pageNo]);

  // On the screen too, when the person turns it: beside the small pages, which
  // stay, the top of a tall page can be far above. Under a finger nothing moves.
  const turn = (next: number) => {
    if (beside) bringTopBack(frame.current);
    onPage(next);
  };

  const rail =
    pages.length > 1 ? (
      <PageRail
        pages={pages}
        current={pageNo}
        onPage={turn}
        pdf={started === ready ? ready : undefined}
        beside={beside}
      />
    ) : null;

  return (
    <>
      <div className="flex items-center justify-between gap-s2">
        <PageControls page={pageNo} total={pages.length} onPage={turn} />
        {failure ? null : <ZoomControls zoom={zoom} onMove={move} />}
      </div>
      <div className="flex max-lg:flex-col max-lg:gap-s2">
        {beside ? rail : null}
        <div className="min-w-0 flex-1">
          <PaperFrame
            frame={frame}
            sheet={sheet}
            page={page}
            zoom={zoom}
            label={t("pageView.enlarged", { page: pageNo })}
            drawn={drawn}
            hidden={failure !== null}
            cover={
              drawn ? null : (
                <div
                  role="status"
                  className="dx-pdf-sheet dx-pdf-skeleton dx-shimmer grid place-items-center rounded-(--radius-control)"
                >
                  <span className="fs-14">
                    {t("pageView.drawing", { page: pageNo })}
                  </span>
                </div>
              )
            }
          >
            {file.kind === "picture" ? (
              file.bytes ? (
                <PictureCanvas
                  name={name}
                  pageNo={pageNo}
                  bytes={file.bytes}
                  mediaType={file.mediaType}
                />
              ) : null
            ) : failure ? null : (
              <PageCanvas
                canvas={canvas}
                name={name}
                pageNo={pageNo}
                describedBy={noteId}
                drawn={drawn}
              />
            )}
            {drawn && !failure ? layer : null}
          </PaperFrame>
          {failure && file.kind === "pdf" ? (
            <PageFailure error={failure.error} onRetry={file.retry} />
          ) : null}
        </div>
        {beside ? null : rail}
      </div>
      {failure ? null : (
        <p
          id={noteId}
          className={note.shown ? "fs-14 text-muted-foreground" : "sr-only"}
        >
          {note.text}
        </p>
      )}
    </>
  );
}
