import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PageFailure } from "./PageFailure";
import type { PageNote, PaperFile, PaperPage } from "./paper";
import { PaperBody } from "./PaperBody";
import { PaperWait } from "./PaperWait";
import { useRoom } from "./useRoom";

/**
 * A paper on the screen, a page at a time: turn the page, or make it larger,
 * by hand or by keys. It does not know where the paper comes from: who shows
 * it hands over its pages and its file, and gets the wait and the failure too.
 * It arranges itself by the room it is given, and not by the window.
 */
export function PaperViewer({
  name,
  failure,
  pages,
  total,
  pageNo,
  onPage,
  file,
  layer,
  note,
  children,
}: {
  name: string;
  /** The paper could not be had at all. */
  failure: { error: unknown; retry: () => void } | null;
  /** Undefined while they are on their way. */
  pages: readonly PaperPage[] | undefined;
  /** How many pages it will have, when that is known before the pages are. */
  total?: number;
  pageNo: number;
  onPage: (page: number) => void;
  file: PaperFile;
  /** Laid over the page once it is drawn. */
  layer?: ReactNode;
  note: PageNote;
  /** Stands under the page. */
  children?: ReactNode;
}) {
  const { t } = useTranslation("directions-intake");
  const viewer = useRef<HTMLElement>(null);
  const { beside } = useRoom(viewer);
  const page = pages?.find((candidate) => candidate.pageNo === pageNo);
  return (
    <section
      ref={viewer}
      aria-label={t("pageView.region", { name })}
      // Focus lands here when Try again removes the button that had it, and when a person presses on the paper's surroundings.
      tabIndex={-1}
      className="dx-viewer flex flex-col gap-s2"
    >
      {failure ? (
        <PageFailure error={failure.error} onRetry={failure.retry} />
      ) : pages && page ? (
        <>
          <PaperBody
            viewer={viewer}
            beside={beside}
            name={name}
            pages={pages}
            page={page}
            onPage={onPage}
            file={file}
            layer={layer}
            note={note}
          />
          {children}
        </>
      ) : (
        <PaperWait page={pageNo} total={total ?? 1} beside={beside} />
      )}
    </section>
  );
}
