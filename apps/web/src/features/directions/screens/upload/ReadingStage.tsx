import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Section } from "@/components/parts/Section";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/errors";
import { sampleFor, type PreviewName } from "./demoDocument";
import { ReadingOutcome } from "./ReadingOutcome";
import { ReadingSteps } from "./ReadingSteps";
import { sizeText } from "./sizeText";
import { isStillWorking, useDocumentReading } from "./useDocumentReading";

/**
 * Follows a stored document while the server reads it, about once a second,
 * and ends on what it found or the plain reason it found nothing. The document
 * id is in the address, so a reload goes on from where it was. The two sample
 * files go on to their scripted review, labelled as a demo, once they are read.
 */
export function ReadingStage({
  documentId,
  onDemo,
  onAgain,
}: {
  documentId: string;
  onDemo: (sample: PreviewName) => void;
  onAgain: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  const { query, retry, retrying } = useDocumentReading(documentId);
  const document = query.data?.data;

  if (query.isError && !document) {
    const { message, traceId } = describeError(query.error, tc);
    return (
      <Section title={t("readText.title")} work>
        <Alert variant="destructive">
          <AlertTitle>{t("readText.checkingFailed")}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
          {traceId ? (
            <AlertDescription>
              {tc("errors.traceId")} <code data-numeric>{traceId}</code>
            </AlertDescription>
          ) : null}
          <AlertAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              className="pointer-coarse:h-11"
            >
              {t("readText.checkingRetry")}
            </Button>
          </AlertAction>
        </Alert>
      </Section>
    );
  }
  if (!document) {
    return (
      <Section title={t("readText.title")} work>
        <p role="status" className="fs-14 text-muted-foreground">
          {t("readText.checking", { name: documentId })}
        </p>
      </Section>
    );
  }

  const sample = sampleFor(document.name);
  return (
    <Section title={t("readText.title")} work>
      <div className="flex flex-col gap-4">
        <p className="fs-14 numeral text-muted-foreground">
          {t("send.facts", {
            name: document.name,
            size: sizeText(t, document.byteSize),
            fingerprint: document.fingerprint,
          })}
        </p>
        <div role="status" aria-live="polite">
          <ReadingSteps steps={document.steps} name={document.name} />
        </div>
        {isStillWorking(document.status) ? null : (
          <ReadingOutcome
            document={document}
            demo={sample !== null && document.status === "READ"}
            retrying={retrying.isPending}
            retryFailed={retrying.isError}
            onRetry={retry}
            onDemo={() => {
              if (sample) onDemo(sample);
            }}
          />
        )}
        {isStillWorking(document.status) ? null : (
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={onAgain}
              className="pointer-coarse:h-11"
            >
              {t("readText.again")}
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}
