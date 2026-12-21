import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";
import { PageCanvas } from "./PageCanvas";
import { isPictureName } from "../uploadRules";
import { PageControls } from "./PageControls";
import { PageFailure } from "./PageFailure";
import { PageLegend } from "./PageLegend";
import { PictureCanvas } from "./PictureCanvas";
import { fileMediaTypeOf, useDocumentFile } from "./useDocumentFile";
import { usePdfDocument } from "./usePdfDocument";

/** The shape of an A4 page, for the moment before the server has said what shape this one is. */
const A4 = "595.28 / 841.89";

/**
 * A person's own stored PDF, drawn a page at a time under the read summary,
 * with the outlines of the text the server found. The pages route gives each
 * page's shape and pieces, the file route gives the bytes, and pdf.js loads
 * only once the bytes have arrived: a file that is refused (403) or missing
 * (404) never fetches it. The summary and counts above stay in every state.
 *
 * With a `layer` (the boxes of the fields found) the faint outlines of every
 * piece are left out, so that the boxes are what the eye finds; the outlines
 * of hidden text stay. With `page` and `onPage` a parent can turn the page, for
 * example to the page a chosen field is on, and still see the person turn it.
 */
export function PageView({
  documentId,
  name,
  page: shown,
  onPage,
  layer,
  initialPage,
}: {
  documentId: string;
  name: string;
  page?: number;
  onPage?: (page: number) => void;
  layer?: (pageNo: number) => ReactNode;
  /** Where an uncontrolled view starts, and turns to when it changes: a link from Spark names the page it read. */
  initialPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  const [own, setOwn] = useState(initialPage ?? 1);
  useEffect(() => {
    if (initialPage !== undefined) setOwn(initialPage);
  }, [initialPage]);
  const setPageNo = (next: number) => {
    setOwn(next);
    onPage?.(next);
  };
  // A photo or a scan is drawn as a picture, with no pdf.js (ADR 0085).
  const picture = isPictureName(name);
  const file = useDocumentFile(documentId, name);
  const pages = useDocumentsPages(documentId);
  const pdf = usePdfDocument(picture ? undefined : file.data);

  const failure =
    file.isError || pages.isError
      ? {
          error: file.error ?? pages.error,
          retry: () => {
            if (file.isError) void file.refetch();
            if (pages.isError) void pages.refetch();
          },
        }
      : null;
  const layout = pages.data?.data.pages ?? [];
  // A page the file does not have (a stale link) shows the first, never an empty frame.
  const wanted = shown ?? own;
  const pageNo = layout.length > 0 && wanted > layout.length ? 1 : wanted;
  const page = layout.find((candidate) => candidate.pageNo === pageNo);

  return (
    <section
      aria-label={t("pageView.region", { name })}
      // Focus lands here when Try again removes the button that had it.
      tabIndex={-1}
      className="flex flex-col gap-s2"
    >
      {failure ? (
        <PageFailure error={failure.error} onRetry={failure.retry} />
      ) : page ? (
        <>
          {picture ? (
            file.data ? (
              <PictureCanvas
                name={name}
                page={page}
                bytes={file.data}
                mediaType={fileMediaTypeOf(name)}
                layer={layer?.(pageNo)}
              />
            ) : (
              <Skeleton
                role="status"
                aria-label={t("pageView.drawing", { page: pageNo })}
                style={{
                  aspectRatio: `${String(page.widthPt)} / ${String(page.heightPt)}`,
                }}
                className="w-full"
              />
            )
          ) : (
            <PageCanvas
              name={name}
              page={page}
              state={file.data ? pdf.state : { status: "loading" }}
              onRetry={pdf.retry}
              layer={layer?.(pageNo)}
            />
          )}
          <PageControls
            page={pageNo}
            total={layout.length}
            onPage={setPageNo}
          />
          {/* The legend speaks of what the server's checks found: a page the AI read from its picture says what it is under the page. */}
          {picture || page.readBy === "MODEL" ? null : (
            <PageLegend segments={page.segments} plain={layer === undefined} />
          )}
        </>
      ) : (
        <Skeleton
          role="status"
          aria-label={t("pageView.drawing", { page: pageNo })}
          style={{ aspectRatio: A4 }}
          className="w-full"
        />
      )}
    </section>
  );
}
