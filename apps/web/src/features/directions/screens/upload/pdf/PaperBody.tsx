import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { bringTopBack } from "./bringTopBack";
import { PageCanvas } from "./PageCanvas";
import { PageControls } from "./PageControls";
import { PageCover } from "./PageCover";
import { PageFailure } from "./PageFailure";
import { PageRail } from "./PageRail";
import {
  tallestOf,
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
  beside,
  name,
  pages,
  page,
  onPage,
  file,
  layer,
  note,
}: {
  viewer: RefObject<HTMLElement | null>;
  /** The small pages have room beside the page. */
  beside: boolean;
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
  const unopened = file.kind === "pdf" && file.state.status === "failed";
  const failed =
    file.kind === "pdf" && (unopened || drawing.failed)
      ? {
          error:
            file.state.status === "failed" ? file.state.error : drawing.error,
          retry: file.retry,
        }
      : null;
  const drawn =
    file.kind === "picture" ? file.bytes !== undefined : drawing.drawn;

  // Another page starts at its top. How far to the side a person looks stays.
  useLayoutEffect(() => {
    if (frame.current) frame.current.scrollTop = 0;
  }, [pageNo]);

  const { zoom, move } = useZoom({
    viewer,
    frame,
    sheet,
    off: failed !== null,
  });

  // The small pages wait until a page of this document stands on the screen: that one goes first.
  const [started, setStarted] = useState<PdfReady>();
  if (ready && drawing.drawn && started !== ready) setStarted(ready);
  const opened = ready !== undefined && started === ready;

  // The page that a person knows without being told: the first one, and one
  // they turned to by its small picture, which says its own number.
  const [heard, setHeard] = useState<number | null>(pageNo);
  if (heard !== null && heard !== pageNo) setHeard(null);

  // On the screen too, when the person turns it: beside the small pages, which
  // stay, the top of a tall page can be far above. Under a finger nothing moves.
  const turn = (next: number) => {
    if (beside) bringTopBack(frame.current);
    onPage(next);
  };

  // Its key keeps it, with its drawings and the focus, when it changes sides.
  const rail =
    pages.length > 1 ? (
      <PageRail
        key="rail"
        pages={pages}
        current={pageNo}
        onPage={(next) => {
          setHeard(next);
          turn(next);
        }}
        pdf={opened ? ready : undefined}
        beside={beside}
      />
    ) : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-s2">
        <PageControls
          page={pageNo}
          total={pages.length}
          onPage={turn}
          quiet={heard === pageNo}
        />
        {failed ? null : <ZoomControls zoom={zoom} onMove={move} />}
      </div>
      <div className={cn("flex", !beside && "flex-col gap-s2")}>
        {beside ? rail : null}
        <div key="page" className={cn("min-w-0", beside && "flex-1")}>
          <PaperFrame
            frame={frame}
            sheet={sheet}
            page={page}
            tallest={tallestOf(pages)}
            zoom={zoom}
            label={t("pageView.frame", { page: pageNo })}
            drawn={drawn}
            failure={
              failed ? (
                <PageFailure error={failed.error} onRetry={failed.retry} />
              ) : null
            }
            // Once a page has been there, the row over it says which one comes next.
            cover={drawn ? null : <PageCover page={pageNo} news={!opened} />}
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
            ) : failed ? null : (
              <PageCanvas
                canvas={canvas}
                name={name}
                pageNo={pageNo}
                describedBy={noteId}
                drawn={drawn}
              />
            )}
            {drawn ? layer : null}
          </PaperFrame>
        </div>
        {beside ? null : rail}
      </div>
      {failed ? null : (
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
