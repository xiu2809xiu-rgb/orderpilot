import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { asksToBePaid } from "@orderpilot/shared";
import {
  useDocumentPayeeRead,
  useDocumentsFields,
} from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { useFirstWait } from "@/lib/useFirstWait";
import { FieldsHead } from "./FieldsHead";
import { ConfirmedHead } from "./ConfirmedHead";
import { FoundColumn } from "./FoundColumn";
import type { FoundField } from "./foundFields";
import { FoundPage } from "./FoundPage";
import { ModelReadBanner } from "./ModelReadBanner";
import { ModelReadLines } from "./ModelReadLines";
import { OpenDemoReview } from "./OpenDemoReview";
import { PaperColumns } from "./PaperColumns";
import { payeeProgressOf, type PayeeOpened } from "./payeeState";
import { useFoundDecisions } from "./useFoundDecisions";
import { isSheetName } from "./uploadRules";
import { useFieldSelection } from "./useFieldSelection";
import { useShownLine } from "./useShownLine";

/**
 * A document whose fields were read: the page on the left with a box on every
 * field found (it stays in view on a wide screen), and on the right the list of
 * fields, the ones to check first. Choosing a field lights its box and turns
 * the page to it, and choosing a box lights its field. One thing is chosen at a
 * time, a field or a line: the last that somebody asked to see. The fields are
 * asked for once, here, because a document only gets here at NEEDS_REVIEW. The
 * page is drawn whatever becomes of that ask, so that a person whose fields
 * cannot be shown still sees their file. A photo or a scan read by a vision
 * model gets a banner and the list "Text the AI read" above its fields (ADR
 * 0085). A person who may decide (Support) gets Confirm and Edit on each field,
 * Not a line on each line and Confirm the document; a confirmed document is
 * read only, with Reopen. Who a proforma invoice asks to be paid is asked
 * beside its fields (ADR 0113). `demo` is true for one of the two sample
 * files, whose scripted review stays one press away, labelled as a demo.
 */
export function FieldsFound({
  document,
  demo,
  onDemo,
  startPage,
}: {
  document: DocumentsRead200Data;
  demo: boolean;
  onDemo: () => void;
  /** The page to open on, from the address (a link from Spark). The first page when left out. */
  startPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  const query = useDocumentsFields(document.id, { query: { retry: false } });
  const result = query.data?.data;
  const modelRead = result?.modelRead ?? null;
  // Known from the document already, so the two are asked for side by side.
  const type = (result ?? document).classification?.decision?.type ?? null;
  const payee = useDocumentPayeeRead(document.id, {
    query: { enabled: asksToBePaid(type), retry: false },
  });
  const coming = useFirstWait(query.isPending);
  // Who gets paid stands above the list, so the two come together.
  const listComing = useFirstWait(query.isPending || payee.isLoading);
  const [payeeOpened, setPayeeOpened] = useState<PayeeOpened>(null);
  const line = useShownLine();
  const { selection, page, setPage, choose, clear, revealed } =
    useFieldSelection(startPage);
  const chooseField = (field: FoundField, from: "list" | "box") => {
    line.show(null);
    choose(field, from);
  };
  const showLine = (shownPage: number, segmentId: string | null) => {
    clear();
    setPage(shownPage);
    line.show(segmentId);
  };
  // Try again removes the button that had focus, and focus would fall to the
  // page body: once the retry has come back with the fields, it moves here.
  const column = useRef<HTMLDivElement>(null);
  const retrying = useRef(false);
  useEffect(() => {
    if (!retrying.current || query.isFetching) return;
    retrying.current = false;
    if (query.isSuccess) column.current?.focus();
  }, [query.isFetching, query.isSuccess]);
  const confirmed = (result?.status ?? document.status) === "CONFIRMED";
  const decide = useFoundDecisions(
    document.id,
    result,
    confirmed,
    payeeProgressOf(
      type,
      payee.data?.data,
      payee.isError,
      payeeOpened !== null,
    ),
  );
  if (!document.counts) return null;

  const sheet = isSheetName(document.name);
  return (
    <div className="flex flex-col gap-4">
      {/* What was decided and how many are left, said politely once per decision. */}
      <p
        role="status"
        aria-live="polite"
        data-slot="review-live"
        className="sr-only"
      >
        {decide.announcement}
      </p>
      {confirmed ? (
        <ConfirmedHead
          documentId={document.id}
          orderNo={result ? result.orderNo : document.orderNo}
          isCustomerPo={document.fieldsReadAs === "CUSTOMER_PO"}
          by={result?.confirmedById ?? null}
          at={result?.confirmedAt ?? null}
          waiting={coming}
          running={decide.running}
          canReopen={decide.can}
          refusal={decide.reopenRefusal}
          onReopen={decide.reopenDocument}
        />
      ) : (
        <FieldsHead
          counts={document.counts}
          sheet={sheet}
          result={result}
          progress={decide.progress}
          can={decide.can}
          waiting={coming}
        />
      )}
      <PaperColumns
        paper={
          <FoundPage
            documentId={document.id}
            name={document.name}
            total={document.counts.pages}
            result={result}
            page={page}
            onPage={setPage}
            selection={selection}
            line={line.line}
            onLineRevealed={line.revealed}
            onChoose={(field) => {
              chooseField(field, "box");
            }}
            onRevealed={revealed}
          />
        }
      >
        <div
          ref={column}
          tabIndex={-1}
          className="flex flex-col gap-4 outline-none"
        >
          {modelRead && !listComing ? (
            <>
              <ModelReadBanner modelRead={modelRead} />
              <ModelReadLines
                lines={modelRead.lines}
                chosen={line.line?.segmentId ?? null}
                onChoose={(chosen) => {
                  showLine(chosen.page, chosen.segmentId);
                }}
              />
            </>
          ) : null}
          <FoundColumn
            documentId={document.id}
            query={query}
            result={result}
            waiting={listComing}
            retry={() => {
              retrying.current = true;
              void query.refetch();
            }}
            selection={selection}
            onChoose={(field) => {
              chooseField(field, "list");
            }}
            onRevealed={revealed}
            toCheck={decide.progress?.toCheck ?? 0}
            decisions={decide.decisions}
            readOnlyNote={!decide.can && !confirmed}
            payee={{
              query: payee,
              opened: payeeOpened,
              onOpen: setPayeeOpened,
            }}
            confirmed={confirmed}
            // A sheet draws no page, so there is nothing to turn to.
            onShow={sheet ? undefined : showLine}
          />
        </div>
      </PaperColumns>
      {demo ? (
        <OpenDemoReview note={t("found.demoNote")} onDemo={onDemo} />
      ) : null}
    </div>
  );
}
