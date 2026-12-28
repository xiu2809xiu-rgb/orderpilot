import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import { sizeText } from "@/lib/sizeText";
import { useKeepFocus } from "@/lib/useKeepFocus";
import { useLongerThan } from "@/lib/useLongerThan";
import { sampleFor, type PreviewName } from "./demoDocument";
import { DocumentBar } from "./DocumentBar";
import { ReadingActions } from "./ReadingActions";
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
  // Each step takes its own button with it: Cancel, Try again, Check again.
  const keepFocus = useKeepFocus(heading);
  const { document, failure, check, checking, retry, retrying } =
    useDocumentReading(documentId);
  const reading = document !== undefined && isStillWorking(document.status);
  const long = useLongerThan(reading, LEAVE_AFTER_MS);
  const waiting = sending !== null || reading;
  const [waited, setWaited] = useState(waiting);
  if (waiting && !waited) setWaited(true);

  if (!sending && !document && failure === null) return <ReadingSkeleton />;

  const name =
    sending?.name ??
    // A deleted upload keeps no name, so none is ever drawn for one (ADR 0090).
    (document?.status === "DELETED" ? t("delete.name") : document?.name) ??
    // The address holds no document this visitor can reach.
    t("wait.unknown");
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
          : sending
            ? sizeText(t, sending.size)
            : undefined
      }
      work
      headingRef={heading}
      className="wrap-anywhere"
    >
      <div className="flex flex-col gap-4" {...keepFocus}>
        {/* The bar says each step, and goes with the last one: a screen reader hears the end from here. */}
        <p role="status" className="sr-only">
          {waited && document && !reading ? t("wait.over") : null}
        </p>
        {failure === null ? null : (
          <ReadingError
            error={failure}
            checking={checking}
            onCheck={check}
            onAgain={onAgain}
          />
        )}
        {/* One bar from the first byte to the last field. */}
        {wait ? (
          <DocumentBar name={name} wait={wait} stalled={failure !== null} />
        ) : null}
        {document && !reading ? (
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
        {sending || document ? (
          <ReadingActions
            sending={sending}
            document={document}
            onCancel={onCancel}
            onAgain={onAgain}
            // Nobody can say that it goes on while the server does not answer.
            mayLeave={long && failure === null}
          />
        ) : null}
      </div>
    </Section>
  );
}
