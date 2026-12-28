import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import { Button } from "@/components/ui/button";
import { sizeText } from "@/lib/sizeText";
import { useLongerThan } from "@/lib/useLongerThan";
import { DeleteUpload } from "./DeleteUpload";
import { sampleFor, type PreviewName } from "./demoDocument";
import { DocumentBar } from "./DocumentBar";
import { ReadingError } from "./ReadingError";
import { ReadingOutcome } from "./ReadingOutcome";
import { ReadingSkeleton } from "./ReadingSkeleton";
import { waitOfReading, waitOfSending } from "./readingWait";
import { isStillWorking, useDocumentReading } from "./useDocumentReading";
import type { Sending } from "./useDocumentUpload";

/** A reading that takes this long may go on without the person. */
const LEAVE_AFTER_MS = 8_000;

/**
 * One card for a document, from the moment its file is sent until it is read:
 * its name, how far it is, and in the same place what came of it, or the plain
 * reason why nothing did. The server is asked about once a second. The document
 * is in the address, so a reload goes on from where it was.
 */
export function ReadingStage({
  sending,
  documentId,
  onCancel,
  onDemo,
  onAgain,
  focusOnOpen = false,
  startPage,
}: {
  /** The file while it is on its way; null once it is stored. */
  sending: Sending | null;
  /** The stored document; null while its file is on its way. */
  documentId: string | null;
  /** Stops the file that is on its way. */
  onCancel: () => void;
  onDemo: (sample: PreviewName) => void;
  onAgain: () => void;
  /** True when the card takes the place of the Read button that was just pressed, which leaves the page. */
  focusOnOpen?: boolean;
  /** The page the address asks for, from a link in Spark. */
  startPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus();
  }, [focusOnOpen]);
  const { query, retry, retrying } = useDocumentReading(documentId);
  const document = query.data?.data;
  const reading = document !== undefined && isStillWorking(document.status);
  const mayLeave = useLongerThan(reading, LEAVE_AFTER_MS);
  const waiting = sending !== null || reading;
  const [waited, setWaited] = useState(waiting);
  if (waiting && !waited) setWaited(true);

  const failure = query.isError ? (
    <ReadingError
      error={query.error}
      onCheck={() => void query.refetch()}
      onAgain={onAgain}
    />
  ) : null;
  if (!sending && !document) {
    // Nothing was ever answered: the address holds no document this visitor can reach.
    return failure ? (
      <Section title={t("wait.unknown")} work headingRef={heading}>
        {failure}
      </Section>
    ) : (
      <ReadingSkeleton />
    );
  }

  const name =
    sending?.name ??
    // A deleted upload keeps no name, so none is ever drawn for one (ADR 0090).
    (document?.status === "DELETED" ? t("delete.name") : document?.name) ??
    "";
  const wait = sending
    ? waitOfSending(sending)
    : reading
      ? waitOfReading(document)
      : null;
  const sample = sampleFor(name);
  return (
    <Section
      title={name}
      intro={
        document
          ? t("send.facts", {
              size: sizeText(t, document.byteSize),
              fingerprint: document.fingerprint,
            })
          : sizeText(t, sending?.size ?? 0)
      }
      work
      headingRef={heading}
      className="wrap-anywhere"
    >
      <div className="flex flex-col gap-4">
        {/* The bar says each step, and goes with the last one: a screen reader hears the end from here. */}
        <p role="status" className="sr-only">
          {waited && !waiting ? t("wait.over") : null}
        </p>
        {failure}
        {wait ? (
          // One bar from the first byte to the last field. Another document in
          // the address starts its own.
          <DocumentBar
            key={name}
            name={name}
            wait={wait}
            stalled={failure !== null}
          />
        ) : null}
        {document && !waiting ? (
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
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {waiting ? null : (
            <Button
              type="button"
              variant="outline"
              onClick={onAgain}
              className="pointer-coarse:h-11"
            >
              {t("readText.again")}
            </Button>
          )}
          {document ? (
            <DeleteUpload
              documentId={document.id}
              status={document.status}
              onDeleted={onAgain}
            />
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              className="pointer-coarse:h-11"
            >
              <X aria-hidden="true" />
              {t("wait.cancel")}
            </Button>
          )}
          {mayLeave ? (
            <p className="fs-14 text-muted-foreground">{t("wait.leave")}</p>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
