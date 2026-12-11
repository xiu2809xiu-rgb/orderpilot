import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";
import { PageCanvas } from "./PageCanvas";
import { PageControls } from "./PageControls";
import { PageFailure } from "./PageFailure";
import { PageLegend } from "./PageLegend";
import { useDocumentFile } from "./useDocumentFile";
import { usePdfDocument } from "./usePdfDocument";

/** The shape of an A4 page, for the moment before the server has said what shape this one is. */
const A4 = "595.28 / 841.89";

/**
 * A person's own stored PDF, drawn a page at a time under the read summary,
 * with the outlines of the text the server found. The pages route gives each
 * page's shape and pieces, the file route gives the bytes, and pdf.js loads
 * only once the bytes have arrived: a file that is refused (403) or missing
 * (404) never fetches it. The summary and counts above stay in every state.
 */
export function PageView({
  documentId,
  name,
}: {
  documentId: string;
  name: string;
}) {
  const { t } = useTranslation("directions-intake");
  const [pageNo, setPageNo] = useState(1);
  const file = useDocumentFile(documentId);
  const pages = useDocumentsPages(documentId);
  const pdf = usePdfDocument(file.data);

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
          <PageCanvas
            name={name}
            page={page}
            state={file.data ? pdf.state : { status: "loading" }}
            onRetry={pdf.retry}
          />
          <PageControls
            page={pageNo}
            total={layout.length}
            onPage={setPageNo}
          />
          <PageLegend segments={page.segments} />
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
