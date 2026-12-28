import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import {
  DEMO_NAME,
  SAMPLE_SHOWN,
  sampleFor,
  type PreviewName,
} from "./demoDocument";
import { DropZone } from "./DropZone";
import { FileRow, type SampleNote } from "./FileRow";
import { OriginQuestion, type Origin } from "./OriginQuestion";
import { ReadBar } from "./ReadBar";
import { RefusedNotes } from "./RefusedNotes";
import { UploadOutcome } from "./UploadOutcome";
import type { DocumentSender } from "./useDocumentUpload";
import type { UploadRow, useUploads } from "./useUploads";

/**
 * The first step: the drop zone with its limits, a row for every file that was
 * taken with its progress, a message for every file that was not, the question
 * whether the file is synthetic demo data, and the one primary button, Read.
 * Read sends the first file to be stored, once the question is answered; the
 * other files say they are not sent. Any of the five kinds is stored; what
 * the server then does with it depends on the kind (ADR 0082). The screen's
 * card follows the file from there. With no file to hand, the demo purchase
 * order starts the scripted reading.
 */
export function AddStage({
  hidden,
  uploads,
  sender,
  onSample,
  focusOnOpen = false,
  onFocused,
}: {
  /** Out of sight while the card stands in its place, with its answers kept for a file that is not taken. */
  hidden: boolean;
  uploads: ReturnType<typeof useUploads>;
  sender: DocumentSender;
  /** The sample Spark will read, from the demo button. */
  onSample: (sample: PreviewName) => void;
  /** True when the form takes the place of the Add another file button that was just pressed, which leaves the page. */
  focusOnOpen?: boolean;
  /** Called once the heading has taken focus, so the screen can forget the press: a later Back or Forward is not one. */
  onFocused?: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { rows, refused, add, remove, dismiss } = uploads;
  const readButton = useRef<HTMLButtonElement>(null);
  // The card that had the focus has gone, and its file was not stored: back to
  // the button that sent it, with the reason above it.
  const wasHidden = useRef(false);
  useEffect(() => {
    if (wasHidden.current && !hidden) readButton.current?.focus();
    wasHidden.current = hidden;
  }, [hidden]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusOnOpen) return;
    heading.current?.focus();
    onFocused?.();
  }, [focusOnOpen, onFocused]);
  const list = useRef<HTMLUListElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  // Where focus goes once a removed row is gone: its successor in the list.
  const [after, setAfter] = useState<{ index: number } | null>(null);
  // No default: Read stays off until the person has chosen.
  const [origin, setOrigin] = useState<Origin | null>(null);
  useEffect(() => {
    if (!after) return;
    const buttons =
      list.current?.querySelectorAll<HTMLElement>("[data-remove]");
    (buttons?.[after.index] ?? zone.current?.querySelector("button"))?.focus();
    setAfter(null);
  }, [after]);

  const checking = rows.some((row) => row.status === "reading");
  // Read sends the first file that was taken: every kind the page takes, the server stores.
  const first = rows.find((row) => row.status === "ready");
  const sending = sender.state.phase === "sending";
  const note = (row: UploadRow): SampleNote | null => {
    if (row.status !== "ready") return null;
    if (row.id !== first?.id) return { kind: "later" };
    if (row.kind === "png" || row.kind === "jpeg") return { kind: "image" };
    if (row.kind === "xlsx" || row.kind === "csv") return { kind: "sheet" };
    const sample = sampleFor(row.name);
    return sample
      ? { kind: "sample", document: SAMPLE_SHOWN[sample] }
      : { kind: "none" };
  };
  const hint = checking
    ? t("startChecking")
    : !first
      ? t("startNeeds")
      : origin === null
        ? t("startOrigin")
        : null;

  async function read() {
    if (!first || origin === null) return;
    const file = uploads.fileOf(first.id);
    if (!file) return;
    const document = await sender.send(file, origin === "synthetic");
    // The stored file leaves the list: Add another file, or a delete of the
    // upload, comes back to the files still to send, never to this one again.
    if (document) remove(first.id);
  }

  return (
    <div hidden={hidden}>
      <Section
        title={t("add.title")}
        intro={t("add.intro")}
        work
        headingRef={heading}
      >
        <div className="flex flex-col gap-4">
          <div ref={zone} data-dropzone="">
            <DropZone
              onFiles={(files) => {
                sender.reset();
                add(files);
              }}
              onDemo={() => {
                onSample(DEMO_NAME);
              }}
            />
          </div>
          <RefusedNotes
            notes={refused}
            onDismiss={(id) => {
              dismiss(id);
              // The message that had focus is gone: the drop zone is the next place.
              zone.current?.querySelector("button")?.focus();
            }}
          />
          {rows.length > 0 ? (
            <ul
              ref={list}
              aria-label={t("files.label")}
              className="flex flex-col gap-2"
            >
              {rows.map((row) => (
                <FileRow
                  key={row.id}
                  row={row}
                  sample={note(row)}
                  onRemove={(id) => {
                    setAfter({
                      index: rows.findIndex((item) => item.id === id),
                    });
                    if (id === first?.id) sender.cancel();
                    sender.reset();
                    remove(id);
                  }}
                />
              ))}
            </ul>
          ) : null}
          {rows.length > 0 ? (
            <OriginQuestion
              value={origin}
              onChange={setOrigin}
              disabled={sending}
            />
          ) : null}
          <UploadOutcome
            state={sender.state}
            onRetry={() => {
              // The message goes with its button, and Read shows the work.
              readButton.current?.focus();
              void read();
            }}
          />
          <ReadBar
            hint={hint}
            disabled={checking || !first || origin === null}
            // Behind the card nobody sees the ring, but a screen reader is
            // told of the work from here: the card's first words came with it.
            sending={sending}
            onRead={() => {
              void read();
            }}
            buttonRef={readButton}
          />
        </div>
      </Section>
    </div>
  );
}
