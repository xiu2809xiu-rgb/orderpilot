import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { useSessionStore } from "@/stores/session";
import { ConfirmedHead } from "./ConfirmedHead";
import { DocumentTypeCard } from "./DocumentTypeCard";
import { LineBox } from "./LineBox";
import { PageView } from "./pdf/PageView";
import { ReadAlert } from "./ReadAlert";
import { ReviewRefusal } from "./ReviewRefusal";
import { CONFIRM_DOCUMENT_ID, whileRunning } from "./reviewState";
import { effectiveType, type Classification } from "./reviewTypes";
import { readsNow, readsNowNames, typeNoteOf } from "./typeNote";
import { SheetSummary } from "./SheetSummary";
import { isSheetName } from "./uploadRules";
import { useTypeDecision } from "./useTypeDecision";

/**
 * A document at rest that has a type and no fields to show: a kind whose
 * fields are not read yet, a document of no known kind (for the person to
 * name), a draft of a kind that is read once a person decides it, or a decided
 * kind whose fields were read as another or not at all (ADR 0096). The page is
 * on the left with the box of the title the type was read from, and on the
 * right the type card and the one primary button, Confirm the document, which
 * waits for the type, and for fields read as that type. A decision for a kind
 * that is read starts the reading and the page follows it. A confirmed
 * document is read only, with Reopen.
 */
export function TypeFound({
  document,
  classification,
  startPage,
}: {
  document: DocumentsRead200Data;
  classification: Classification;
  startPage?: number;
}) {
  const { t, i18n } = useTranslation("directions-intake");
  const can = useSessionStore(
    (state) => state.session?.permissions.includes("documents.review") ?? false,
  );
  const [page, setPage] = useState(startPage ?? 1);
  useEffect(() => {
    if (startPage !== undefined) setPage(startPage);
  }, [startPage]);
  const [line, setLine] = useState<string | null>(null);
  const [focusTo, setFocusTo] = useState<string | null>(null);
  // The page draws the new state after the answer, so focus is tried again when the status changes.
  useEffect(() => {
    if (focusTo) globalThis.document.getElementById(focusTo)?.focus();
  }, [focusTo, document.status]);
  const decide = useTypeDecision(document.id, setFocusTo);
  const layout = useDocumentsPages(document.id).data?.data.pages ?? [];
  const confirmed = document.status === "CONFIRMED";
  const decided = classification.decision !== null;
  const sheet = isSheetName(document.name);
  const shownType = effectiveType(classification);
  const noteFacts = typeNoteOf({
    type: shownType,
    decided,
    confirmed,
    fieldsReadAs: document.fieldsReadAs,
  });
  const note = t(`type.found.${noteFacts.key}`, {
    type: t(`type.aNames.${noteFacts.type}`),
    readAs: noteFacts.readAs ? t(`type.aNames.${noteFacts.readAs}`) : "",
    // From the one list the server reads, so the words cannot fall behind it.
    readNow: readsNowNames(i18n.language, (type) => t(`type.aNames.${type}`)),
  });
  // The server refuses a decided kind whose fields were not read as it, so the button says why it waits.
  const notReadAs =
    decided && readsNow(shownType) && document.fieldsReadAs !== shownType;
  const confirming = whileRunning(decide.running, CONFIRM_DOCUMENT_ID);
  const refusal = decide.refusal ? (
    <ReviewRefusal
      refusal={decide.refusal}
      fields={[]}
      warnings={[]}
      id="found-document-refusal"
    />
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <p role="status" aria-live="polite" className="sr-only">
        {decide.announcement}
      </p>
      {confirmed ? (
        <ConfirmedHead
          documentId={document.id}
          orderNo={document.orderNo}
          // Fields of another type than a customer PO make no order.
          isCustomerPo={false}
          by={null}
          at={null}
          running={decide.running}
          canReopen={can}
          refusal={refusal}
          onReopen={() => void decide.reopenDocument()}
        />
      ) : document.counts ? (
        <ReadAlert counts={document.counts} sheet={sheet} />
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
        <div className="lg:sticky lg:top-[calc(var(--review-bar,5rem)+0.75rem)]">
          {sheet ? (
            <SheetSummary
              documentId={document.id}
              name={document.name}
              sheets={document.counts?.pages ?? 1}
            />
          ) : (
            <PageView
              documentId={document.id}
              name={document.name}
              total={document.counts?.pages}
              page={page}
              onPage={setPage}
              layer={(pageNo) => (
                <LineBox
                  page={layout.find((p) => p.pageNo === pageNo)}
                  segmentId={line}
                />
              )}
            />
          )}
        </div>
        <div className="flex flex-col gap-4">
          <DocumentTypeCard
            documentId={document.id}
            documentVersion={document.documentVersion}
            classification={classification}
            canDecide={can && document.status === "NEEDS_REVIEW"}
            fieldsMissing={!document.fieldsRead}
            readAs={document.fieldsReadAs}
            notAPo={false}
            // A sheet draws no page, so there is nothing to turn to.
            onShow={
              sheet
                ? undefined
                : (shownPage, segmentId) => {
                    setPage(shownPage);
                    setLine(segmentId);
                  }
            }
          />
          <p className="fs-14 text-muted-foreground">{note}</p>
          {confirmed ? null : can ? (
            <div className="flex flex-col items-start gap-2">
              <ProgressButton
                id={CONFIRM_DOCUMENT_ID}
                type="button"
                progress={confirming.progress}
                disabled={!decided || notReadAs || confirming.disabled}
                aria-describedby={
                  decided && !notReadAs ? undefined : "type-confirm-why"
                }
                onClick={() => void decide.confirmDocument()}
                className="pointer-coarse:h-11"
              >
                {t("type.found.confirmButton")}
              </ProgressButton>
              {decided && !notReadAs ? null : (
                <p
                  id="type-confirm-why"
                  className="fs-14 text-muted-foreground"
                >
                  {t(
                    decided
                      ? "found.confirm.notReadAs"
                      : "found.confirm.typeLeft",
                  )}
                </p>
              )}
              {refusal}
            </div>
          ) : (
            <p className="fs-14 text-muted-foreground">
              {t("type.card.noDecide")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
