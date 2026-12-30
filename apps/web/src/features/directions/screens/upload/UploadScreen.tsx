import { Info } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/parts/PageHeader";
import { useLongerThan } from "@/lib/useLongerThan";
import { useSessionStore } from "@/stores/session";
import { AddStage } from "./AddStage";
import type { PreviewName } from "./demoDocument";
import { DemoReview } from "./DemoReview";
import { ReadingStage } from "./ReadingStage";
import { UploadDenied } from "./UploadDenied";
import { useDocumentUpload } from "./useDocumentUpload";
import { useFollowedDocument } from "./useFollowedDocument";
import { useStopStrayDrops } from "./useStopStrayDrops";
import { useUploads } from "./useUploads";

/** Most files are stored, or refused, sooner: the form stays, and its button shows the ring. */
const CARD_AFTER_MS = 400;

/**
 * Upload and review, the entry point for a document: add files (checked in the
 * browser, with their limits written first), let Spark read the demo purchase
 * order, then review what it read against the page. Only a role that may upload
 * documents sees it; any other role gets the reason. Read sends the first file
 * to be stored, and one card then takes the place of the form and follows the
 * file until it is read. The two sample files go on to a scripted review,
 * labelled as a demo. A review that is not finished is guarded against leaving,
 * and a file dropped outside the drop zone is stopped.
 */
export default function UploadScreen() {
  // The form kit's words come with the page: asked for by the first press on a
  // form, they would put the page's skeleton in its place for a moment.
  const { t } = useTranslation(["directions-intake", "form"]);
  const allowed = useSessionStore(
    (state) => state.session?.permissions.includes("documents.upload") ?? false,
  );
  const { followed, startPage, follow } = useFollowedDocument();
  const uploads = useUploads();
  const sender = useDocumentUpload();
  const { state: sent, reset } = sender;
  const [demo, setDemo] = useState<{
    sample: PreviewName;
    read: boolean;
  } | null>(null);
  // The form takes the place of the button that was just pressed. Not on a
  // fresh load, nor on Back and Forward, where focus is left where it is.
  const [again, setAgain] = useState(false);
  const focused = useCallback(() => {
    setAgain(false);
  }, []);
  useStopStrayDrops();

  // A document in the address comes before the one that was just sent.
  const sending = followed === null && sent.phase === "sending" ? sent : null;
  const stored =
    followed === null && sent.phase === "stored" ? sent.document.id : null;
  const inDemo = demo !== null;
  // The document of the file that was sent from here. The server may know it
  // by another name, so only this says that the card goes on with it.
  const [own, setOwn] = useState<string | null>(null);
  if (stored !== null && stored !== own) setOwn(stored);
  useEffect(() => {
    if (followed !== null) reset();
    // From here on a reload goes on with it. The review of a sample is not disturbed.
    else if (stored !== null && !inDemo) follow(stored);
  }, [followed, stored, inDemo, follow, reset]);
  const slow = useLongerThan(sending !== null, CARD_AFTER_MS);
  const documentId = followed ?? stored;
  const card = documentId !== null || slow;

  const startAgain = () => {
    setAgain(true);
    setDemo(null);
    // What came of a file while something else was on the page has not been
    // seen yet: it is shown now.
    if (followed === null && !inDemo) reset();
    follow(null);
  };

  if (!allowed) return <UploadDenied />;

  return (
    <div className="dx-sheet dx-page">
      <PageHeader title={t("title")} intro={t("intro")} />
      <p className="fs-14 flex items-start gap-2 text-muted-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t("preview")}
      </p>
      {demo ? (
        <DemoReview
          key={demo.sample}
          sample={demo.sample}
          read={demo.read}
          onAgain={startAgain}
        />
      ) : (
        <>
          {followed === null ? (
            <AddStage
              hidden={card}
              uploads={uploads}
              sender={sender}
              onSample={(sample) => {
                reset();
                setDemo({ sample, read: true });
              }}
              focusOnOpen={again}
              onFocused={focused}
            />
          ) : null}
          {card ? (
            <ReadingStage
              // One card from the press until the file is read. Another
              // document in the address gets a card of its own.
              key={
                documentId === null || documentId === own ? "own" : documentId
              }
              sending={sending}
              documentId={documentId}
              startPage={startPage}
              onCancel={sender.cancel}
              focusOnOpen={sending !== null || stored !== null}
              onDemo={(sample) => {
                setDemo({ sample, read: false });
              }}
              onAgain={startAgain}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
