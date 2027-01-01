import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";
import { isPictureName } from "../uploadRules";
import { OutlineLayer } from "./OutlineLayer";
import { PageLegend } from "./PageLegend";
import { pageNote } from "./pageNote";
import { PaperViewer } from "./PaperViewer";
import { fileMediaTypeOf, useDocumentFile } from "./useDocumentFile";
import { usePdfDocument } from "./usePdfDocument";

/**
 * A person's own stored file in the viewer, with the outlines of the text the
 * server found. The pages route gives each page's shape and pieces, the file
 * route gives the bytes, and pdf.js loads only once the bytes have arrived: a
 * file that is refused (403) or missing (404) never fetches it.
 *
 * With a `layer` (the boxes of the fields found) the faint outlines of every
 * piece are left out, so that the boxes are what the eye finds; the outlines
 * of hidden text stay. With `page` and `onPage` a parent can turn the page, for
 * example to the page a chosen field is on, and still see the person turn it.
 * What came once stays on the screen when it is asked for again and that fails.
 */
export function PageView({
  documentId,
  name,
  total,
  page: shown,
  onPage,
  layer,
  outlined = layer === undefined,
  initialPage,
}: {
  documentId: string;
  name: string;
  /** How many pages the document has, which its own record says before the pages come. Undefined when it does not. */
  total: number | undefined;
  page?: number;
  onPage?: (page: number) => void;
  layer?: (pageNo: number) => ReactNode;
  /** True to keep the faint outline of every piece under a `layer` that has no boxes of fields. */
  outlined?: boolean;
  /** Where an uncontrolled view starts, and turns to when it changes: a link from Spark names the page it read. */
  initialPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  const [own, setOwn] = useState(initialPage ?? 1);
  useEffect(() => {
    if (initialPage !== undefined) setOwn(initialPage);
  }, [initialPage]);
  // A photo or a scan is drawn as a picture, with no pdf.js (ADR 0085).
  const picture = isPictureName(name);
  const file = useDocumentFile(documentId, name);
  const pages = useDocumentsPages(documentId);
  const pdf = usePdfDocument(picture ? undefined : file.data);

  const layout = pages.data?.data.pages;
  // A page the file does not have (a stale link) shows the first, never an empty frame.
  const wanted = shown ?? own;
  const pageNo = layout && wanted > layout.length ? 1 : wanted;
  const page = layout?.find((candidate) => candidate.pageNo === pageNo);
  const missing = [file, pages].find((one) => one.isError && !one.data);

  return (
    <PaperViewer
      name={name}
      failure={
        missing
          ? {
              error: missing.error,
              retry: () => {
                if (file.isError) void file.refetch();
                if (pages.isError) void pages.refetch();
              },
            }
          : null
      }
      pages={layout}
      total={total}
      pageNo={pageNo}
      onPage={(next) => {
        setOwn(next);
        onPage?.(next);
      }}
      file={
        picture
          ? {
              kind: "picture",
              bytes: file.data,
              mediaType: fileMediaTypeOf(name),
            }
          : {
              kind: "pdf",
              state: file.data ? pdf.state : { status: "loading" },
              retry: pdf.retry,
            }
      }
      layer={
        page && (
          <>
            {picture ? null : (
              <OutlineLayer segments={page.segments} onlyHidden={!outlined} />
            )}
            {layer?.(pageNo)}
          </>
        )
      }
      note={pageNote(page, picture, t)}
    >
      {/* The legend speaks of what the server's checks found: a page the AI read from its picture says what it is under the page. */}
      {!page || picture || page.readBy === "MODEL" ? null : (
        <PageLegend segments={page.segments} plain={outlined} />
      )}
    </PaperViewer>
  );
}
