import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import { Button } from "@/components/ui/button";
import { sampleFor, type PreviewName } from "./demoDocument";
import { DeleteUpload } from "./DeleteUpload";
import { ReadingError } from "./ReadingError";
import { ReadingOutcome } from "./ReadingOutcome";
import { ReadingSteps } from "./ReadingSteps";
import { sizeText } from "@/lib/sizeText";
import { VisionProgress } from "./VisionProgress";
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
  focusOnOpen = false,
  onFocused,
  startPage,
}: {
  documentId: string;
  onDemo: (sample: PreviewName) => void;
  onAgain: () => void;
  /** True when the card takes the place of the Read button that was just pressed, which leaves the page. */
  focusOnOpen?: boolean;
  /** Called once the heading has taken focus, so the screen can forget the press: a later Back or Forward is not one. */
  onFocused?: () => void;
  /** The page the address asks for, from a link in Spark. */
  startPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusOnOpen) return;
    heading.current?.focus();
    onFocused?.();
  }, [focusOnOpen, onFocused]);
  const { query, retry, retrying } = useDocumentReading(documentId);
  const document = query.data?.data;

  const failure = query.isError ? (
    <ReadingError
      error={query.error}
      onCheck={() => void query.refetch()}
      onAgain={onAgain}
    />
  ) : null;
  // Nothing was ever answered: the address holds no document this visitor can reach.
  if (failure && !document) {
    return (
      <Section title={t("readText.title")} work headingRef={heading}>
        {failure}
      </Section>
    );
  }
  if (!document) {
    return (
      <Section title={t("readText.title")} work headingRef={heading}>
        <p role="status" className="fs-14 text-muted-foreground">
          {t("readText.checking", { name: documentId })}
        </p>
      </Section>
    );
  }

  const sample = sampleFor(document.name);
  // A deleted upload keeps no name, so none is ever drawn for one (ADR 0090).
  const shownName =
    document.status === "DELETED" ? t("delete.name") : document.name;
  return (
    <Section title={t("readText.title")} work headingRef={heading}>
      <div className="flex flex-col gap-4">
        {failure}
        <p className="fs-14 numeral text-muted-foreground">
          {t("send.facts", {
            name: shownName,
            size: sizeText(t, document.byteSize),
            fingerprint: document.fingerprint,
          })}
        </p>
        <div role="status" aria-live="polite">
          <ReadingSteps
            steps={document.steps}
            name={shownName}
            failed={
              document.status === "REFUSED" || document.status === "FAILED"
            }
          />
          {document.vision && isStillWorking(document.status) ? (
            <VisionProgress vision={document.vision} />
          ) : null}
        </div>
        {isStillWorking(document.status) ? null : (
          <ReadingOutcome
            document={document}
            demo={
              sample !== null &&
              (document.status === "READ" || document.status === "NEEDS_REVIEW")
            }
            retrying={retrying.isPending}
            retryFailed={retrying.isError}
            onRetry={retry}
            startPage={startPage}
            onDemo={() => {
              if (sample) onDemo(sample);
            }}
          />
        )}
        <div className="flex flex-wrap items-center gap-3">
          {isStillWorking(document.status) ? null : (
            <Button
              type="button"
              variant="outline"
              onClick={onAgain}
              className="pointer-coarse:h-11"
            >
              {t("readText.again")}
            </Button>
          )}
          <DeleteUpload
            documentId={document.id}
            status={document.status}
            onDeleted={onAgain}
          />
        </div>
      </div>
    </Section>
  );
}
