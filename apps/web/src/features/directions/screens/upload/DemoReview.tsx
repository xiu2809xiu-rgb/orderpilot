import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { DemoReviewSkeleton } from "./DemoReviewSkeleton";
import { useDemoDocument, type PreviewName } from "./demoDocument";
import { ReadStage } from "./ReadStage";
import { ReviewLeaveDialog } from "./ReviewLeaveDialog";
import { ReviewLeaveGuard } from "./ReviewLeaveGuard";
import { ReviewStage } from "./ReviewStage";

/**
 * The scripted review of a sample document, labelled as a demo: its reading
 * first, unless the server has just read the same file, then the review. From
 * its start until it is finished, leaving it is asked about.
 */
export function DemoReview({
  sample,
  read,
  onAgain,
}: {
  sample: PreviewName;
  /** Whether its reading is shown first. */
  read: boolean;
  /** Leaves the review for another file. */
  onAgain: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const [reading, setReading] = useState(read);
  const [finished, setFinished] = useState(false);
  const [asking, setAsking] = useState(false);
  const document = useDemoDocument(sample, true);
  const isRead = useCallback(() => {
    setReading(false);
  }, []);
  return (
    <>
      <ReviewLeaveGuard active={!finished} />
      {reading ? (
        <ReadStage name={`${sample}.pdf`} onDone={isRead} />
      ) : document.isError ? (
        <Alert variant="destructive">
          <AlertTitle>{t("review.failed")}</AlertTitle>
          <AlertDescription>{t("review.failedHelp")}</AlertDescription>
          <AlertAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void document.refetch();
              }}
            >
              {t("review.retry")}
            </Button>
          </AlertAction>
        </Alert>
      ) : document.data ? (
        <ReviewStage
          document={document.data}
          onFinished={() => {
            setFinished(true);
          }}
          onAgain={() => {
            // A review in progress is asked about first, as when leaving the page.
            if (finished) onAgain();
            else setAsking(true);
          }}
        />
      ) : (
        <DemoReviewSkeleton />
      )}
      <ReviewLeaveDialog
        open={asking}
        onStay={() => {
          setAsking(false);
        }}
        onLeave={onAgain}
      />
    </>
  );
}
