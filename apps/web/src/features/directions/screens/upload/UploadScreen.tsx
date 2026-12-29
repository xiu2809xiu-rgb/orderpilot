import { Info } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useSessionStore } from "@/stores/session";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { PageHeader } from "@/components/parts/PageHeader";
import { AddStage } from "./AddStage";
import { DemoReviewSkeleton } from "./DemoReviewSkeleton";
import { DEMO_NAME, useDemoDocument, type PreviewName } from "./demoDocument";
import { ReadingStage } from "./ReadingStage";
import { ReadStage } from "./ReadStage";
import { ReviewLeaveDialog } from "./ReviewLeaveDialog";
import { ReviewLeaveGuard } from "./ReviewLeaveGuard";
import { ReviewStage } from "./ReviewStage";
import { UploadDenied } from "./UploadDenied";
import { useDocumentUpload } from "./useDocumentUpload";
import { useStopStrayDrops } from "./useStopStrayDrops";
import { useUploads } from "./useUploads";

type Stage = "add" | "read" | "review";

/** The document being followed is in the address, so a reload resumes it. */
const DOCUMENT_PARAM = "document";
const documentIdSchema = z.uuid();
/** A link from Spark names the page it read: 1 to 9999, or it is ignored. */
const pageSchema = z.string().regex(/^[1-9][0-9]{0,3}$/);

/**
 * Upload and review, the entry point for a document: add files (checked in the
 * browser, with their limits written first), let Spark read the demo purchase
 * order, then review what it read against the page. Only a role that may upload
 * documents sees it; any other role gets the reason. Read sends the first file
 * to be stored, and the page then follows the server as it reads the file. The
 * two sample files go on to a scripted review, labelled as a demo, once they
 * are read. A reading that has started and a review that is not finished are
 * guarded against leaving, and a file dropped outside the drop zone is stopped.
 */
export default function UploadScreen() {
  // The form kit's words come with the page: asked for by the first press on a
  // form, they would put the page's skeleton in its place for a moment.
  const { t } = useTranslation(["directions-intake", "form"]);
  const allowed = useSessionStore(
    (state) => state.session?.permissions.includes("documents.upload") ?? false,
  );
  const [stage, setStage] = useState<Stage>("add");
  const [params, setParams] = useSearchParams();
  const parsed = documentIdSchema.safeParse(params.get(DOCUMENT_PARAM));
  const followed = parsed.success ? parsed.data : null;
  const pageParam = pageSchema.safeParse(params.get("page"));
  const startPage = pageParam.success ? Number(pageParam.data) : undefined;
  const uploads = useUploads();
  const sender = useDocumentUpload();
  // Which preview document Spark reads is chosen by the file added, when Read with Spark is pressed.
  const [preview, setPreview] = useState<PreviewName>(DEMO_NAME);
  const [finished, setFinished] = useState(false);
  const [askingAgain, setAskingAgain] = useState(false);
  // Which card took the place of a button that was just pressed, so focus goes
  // to its heading. Null on a fresh load, where focus is left where it is, and
  // again once the heading has taken focus, so Back and Forward move none.
  const [opened, setOpened] = useState<"reading" | "add" | null>(null);
  const focused = useCallback(() => {
    setOpened(null);
  }, []);
  useStopStrayDrops();
  const demo = useDemoDocument(preview, stage !== "add");
  const follow = (id: string | null) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id) next.set(DOCUMENT_PARAM, id);
        else next.delete(DOCUMENT_PARAM);
        return next;
      },
      // Following a stored document takes the place of the add form in the
      // history: Back from the reading page leaves it, instead of returning to a
      // form that still holds the file that was just stored.
      { replace: id !== null },
    );
  };
  const startAgain = () => {
    setOpened("add");
    setAskingAgain(false);
    setFinished(false);
    sender.reset();
    follow(null);
    setStage("add");
  };
  const reading = useCallback(() => {
    setStage("review");
  }, []);

  if (!allowed) return <UploadDenied />;

  return (
    <div className="dx-sheet dx-page">
      {/* A router asks one guard at a time, and a stored document's form brings its own. */}
      {stage === "add" ? null : <ReviewLeaveGuard active={!finished} />}
      <PageHeader title={t("title")} intro={t("intro")} />
      <p className="fs-14 flex items-start gap-2 text-muted-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t("preview")}
      </p>
      {stage === "add" && followed === null ? (
        <AddStage
          uploads={uploads}
          sender={sender}
          onRead={(sample) => {
            setPreview(sample);
            setStage("read");
          }}
          onStored={(id) => {
            setOpened("reading");
            follow(id);
          }}
          focusOnOpen={opened === "add"}
          onFocused={focused}
        />
      ) : null}
      {stage === "add" && followed !== null ? (
        <ReadingStage
          documentId={followed}
          startPage={startPage}
          focusOnOpen={opened === "reading"}
          onFocused={focused}
          onDemo={(sample) => {
            setPreview(sample);
            setStage("read");
          }}
          onAgain={startAgain}
        />
      ) : null}
      {stage !== "add" && demo.isError ? (
        <Alert variant="destructive">
          <AlertTitle>{t("review.failed")}</AlertTitle>
          <AlertDescription>{t("review.failedHelp")}</AlertDescription>
          <AlertAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void demo.refetch();
              }}
            >
              {t("review.retry")}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      {stage !== "add" && demo.isPending ? <DemoReviewSkeleton /> : null}
      {stage === "read" && demo.data ? (
        <ReadStage document={demo.data} onDone={reading} />
      ) : null}
      {stage === "review" && demo.data ? (
        <ReviewStage
          document={demo.data}
          onFinished={() => {
            setFinished(true);
          }}
          onAgain={() => {
            // A review in progress is asked about first, as when leaving the page.
            if (finished) startAgain();
            else setAskingAgain(true);
          }}
        />
      ) : null}
      <ReviewLeaveDialog
        open={askingAgain}
        onStay={() => {
          setAskingAgain(false);
        }}
        onLeave={startAgain}
      />
    </div>
  );
}
