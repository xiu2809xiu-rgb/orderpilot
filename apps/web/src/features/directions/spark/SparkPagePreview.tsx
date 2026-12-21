import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  useDocumentsPages,
  useDocumentsRead,
} from "@/lib/api/generated/endpoints/documents/documents";
import { useDocumentFile } from "../screens/upload/pdf/useDocumentFile";
import { usePdfDocument } from "../screens/upload/pdf/usePdfDocument";
import { isPictureName, isSheetName } from "../screens/upload/uploadRules";
import { SparkLink } from "./SparkLink";
import { SparkPageDrawing, WIDTH_PX } from "./SparkPageDrawing";
import { SparkPageProblem } from "./SparkPageProblem";

/** What the preview is doing, for the live region of the button. */
export type PreviewState = "loading" | "drawn" | "none";

/**
 * The page Spark read, drawn small in the browser from the stored file the
 * person may already fetch, with no new route. It is never sent to the model.
 * One component, one download: the file is dropped when the preview closes
 * (`gcTime: 0` of the file query). The state goes up to the button, whose polite live region is mounted
 * before the picture and says it that the button holds, and nothing here moves focus.
 */
export function SparkPagePreview({
  documentId,
  page,
  label,
  openTo,
  onState,
}: {
  documentId: string;
  page: number;
  label: string;
  openTo: string | null;
  onState: (state: PreviewState) => void;
}) {
  const { t } = useTranslation("directions-spark");
  const view = useDocumentsRead(documentId, { query: { retry: false } });
  const name = view.data?.data.name ?? "";
  const picture = isPictureName(name);
  const sheet = isSheetName(name);
  const ready = view.isSuccess && !sheet;
  const file = useDocumentFile(documentId, name, { enabled: ready });
  const layout = useDocumentsPages(documentId, {
    query: { enabled: ready, retry: false },
  });
  const pdf = usePdfDocument(picture ? undefined : file.data);
  const shape = layout.data?.data.pages.find((p) => p.pageNo === page);
  const problem = view.error ?? file.error ?? layout.error;
  const drawn = ready && file.isSuccess && shape !== undefined;
  // The picture itself settles later than the bytes: pdf.js loads, then draws.
  const [outcome, setOutcome] = useState<"ok" | "failed" | null>(null);
  const noPage = ready && layout.isSuccess && shape === undefined;
  const settled =
    problem !== null || sheet || noPage || (drawn && outcome !== null);
  const state: PreviewState = !settled
    ? "loading"
    : drawn && outcome === "ok"
      ? "drawn"
      : "none";
  useEffect(() => {
    onState(state);
    return () => {
      onState("none");
    };
  }, [state, onState]);

  return (
    <section
      aria-label={t("page.region", { name: name === "" ? label : name })}
      // Try again removes the button that had focus: it goes to the region.
      tabIndex={-1}
      className="flex flex-col gap-2"
    >
      {problem !== null ? (
        <SparkPageProblem
          error={problem}
          retry={() => {
            if (view.isError) void view.refetch();
            if (file.isError) void file.refetch();
            if (layout.isError) void layout.refetch();
          }}
        />
      ) : sheet ? (
        <p className="fs-14 text-muted-foreground">{t("page.sheet")}</p>
      ) : noPage ? (
        <p className="fs-14 text-muted-foreground">{t("page.noSuchPage")}</p>
      ) : drawn ? (
        <SparkPageDrawing
          name={name}
          page={page}
          shape={shape}
          bytes={file.data}
          picture={picture}
          pdf={pdf}
          onSettled={setOutcome}
        />
      ) : (
        <div
          aria-hidden="true"
          style={{ width: WIDTH_PX, aspectRatio: "595.28 / 841.89" }}
          className="animate-pulse rounded-md bg-muted motion-reduce:animate-none"
        />
      )}
      {openTo !== null && drawn ? (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="w-fit pointer-coarse:min-h-11"
        >
          <SparkLink to={openTo}>
            {t("page.openFull")}
            <ExternalLink aria-hidden="true" />
          </SparkLink>
        </Button>
      ) : null}
    </section>
  );
}
