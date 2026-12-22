import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { useSessionStore } from "@/stores/session";
import { ConfirmedHead } from "./ConfirmedHead";
import { DocumentTypeCard } from "./DocumentTypeCard";
import { LineBox } from "./LineBox";
import { PageView } from "./pdf/PageView";
import { ReadAlert } from "./ReadAlert";
import { ReviewRefusal } from "./ReviewRefusal";
import { effectiveType, type Classification } from "./reviewTypes";
import { SheetSummary } from "./SheetSummary";
import { isSheetName } from "./uploadRules";
import { useTypeDecision } from "./useTypeDecision";

const CONFIRM_ID = "type-confirm-document";

/**
 * A document at rest that has a type and no fields to show: another kind of
 * document (a later version reads the fields of the known kinds; a document of
 * no known kind is for the person to name), or a customer PO draft whose
 * evidence fell short, which is read once a person decides it is one.
 * The page is on the left with the box of the title the type was read from,
 * and on the right the type card and the one primary button, Confirm the
 * document, which waits for the type. A Customer PO decision starts the
 * reading and the page follows it. A confirmed document is read only, with
 * Reopen.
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
  const { t } = useTranslation("directions-intake");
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
  const note =
    shownType === "CUSTOMER_PO"
      ? t("type.found.poDraft")
      : shownType === "OTHER"
        ? t("type.found.unknown")
        : t("type.found.other");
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
          by={null}
          at={null}
          busy={decide.busy}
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
            <SheetSummary documentId={document.id} name={document.name} />
          ) : (
            <PageView
              documentId={document.id}
              name={document.name}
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
            notAPo={false}
            onShow={(shownPage, segmentId) => {
              setPage(shownPage);
              setLine(segmentId);
            }}
          />
          <p className="fs-14 text-muted-foreground">{note}</p>
          {confirmed ? null : can ? (
            <div className="flex flex-col items-start gap-2">
              <Button
                id={CONFIRM_ID}
                type="button"
                disabled={!decided || decide.busy}
                aria-describedby={decided ? undefined : "type-confirm-why"}
                onClick={() => void decide.confirmDocument()}
                className="pointer-coarse:h-11"
              >
                {t("type.found.confirmButton")}
              </Button>
              {decided ? null : (
                <p
                  id="type-confirm-why"
                  className="fs-14 text-muted-foreground"
                >
                  {t("found.confirm.typeLeft")}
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
