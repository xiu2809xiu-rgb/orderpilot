import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  useDocumentsFields,
  useDocumentsPages,
} from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { FieldBoxes } from "./FieldBoxes";
import { FieldsHead } from "./FieldsHead";
import { ConfirmedHead } from "./ConfirmedHead";
import { FoundColumn } from "./FoundColumn";
import { LineBox } from "./LineBox";
import { ModelReadBanner } from "./ModelReadBanner";
import { ModelReadLines } from "./ModelReadLines";
import { PageView } from "./pdf/PageView";
import { SheetSummary } from "./SheetSummary";
import { useFoundDecisions } from "./useFoundDecisions";
import { isPictureName, isSheetName } from "./uploadRules";
import { useFieldSelection } from "./useFieldSelection";

/**
 * A document whose fields were read: the page on the left with a box on every
 * field found (it stays in view on a wide screen), and on the right the list of
 * fields, the ones to check first. Choosing a field lights its box and turns
 * the page to it, and choosing a box lights its field. The fields are asked
 * for once, here, because a document only gets here at NEEDS_REVIEW. The page
 * is drawn whatever becomes of that ask, so that a person whose fields cannot
 * be shown still sees their file. A spreadsheet or CSV has nothing to draw, so
 * its sheets are shown by their counts in the page's place, with no boxes
 * (ADR 0082). A photo or a scan read by a vision model gets a banner and the
 * list "Text the AI read" above its fields, and its boxes are padded, since
 * the model placed them (ADR 0085): on every page of a picture, and on the
 * pages of a PDF that the model read. A person who may decide (Support) gets
 * Confirm and Edit on each field, Not a line on each line and Confirm the
 * document; a confirmed document is read only, with Reopen. `demo` is true for one of the two sample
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
  const picture = isPictureName(document.name);
  // The same ask as the page's own: asked once, shared by the query cache.
  const layout = useDocumentsPages(document.id).data?.data.pages ?? [];
  const [line, setLine] = useState<string | null>(null);
  const { selection, page, setPage, choose, revealed } =
    useFieldSelection(startPage);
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
  const decide = useFoundDecisions(document.id, result, confirmed);
  if (!document.counts) return null;

  const sheet = isSheetName(document.name);
  const fields = result?.fields ?? [];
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
          busy={decide.busy}
          canReopen={decide.can}
          refusal={decide.reopenRefusal}
          onReopen={decide.reopenDocument}
        />
      ) : (
        <FieldsHead
          counts={document.counts}
          sheet={sheet}
          canDecide={decide.can}
          result={result}
        />
      )}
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
              layer={
                fields.length > 0 || modelRead
                  ? (pageNo) => (
                      <>
                        <FieldBoxes
                          fields={fields}
                          pageNo={pageNo}
                          selection={selection}
                          approximate={
                            picture ||
                            layout.find((p) => p.pageNo === pageNo)?.readBy ===
                              "MODEL"
                          }
                          onChoose={(field) => {
                            choose(field, "box");
                          }}
                          onRevealed={revealed}
                        />
                        <LineBox
                          page={layout.find((p) => p.pageNo === pageNo)}
                          segmentId={line}
                        />
                      </>
                    )
                  : undefined
              }
            />
          )}
        </div>
        <div
          ref={column}
          tabIndex={-1}
          className="flex flex-col gap-4 outline-none"
        >
          {modelRead ? (
            <>
              <ModelReadBanner modelRead={modelRead} />
              <ModelReadLines
                lines={modelRead.lines}
                chosen={line}
                onChoose={(chosen) => {
                  setLine(chosen.segmentId);
                  setPage(chosen.page);
                }}
              />
            </>
          ) : null}
          <FoundColumn
            documentId={document.id}
            query={query}
            result={result}
            retry={() => {
              retrying.current = true;
              void query.refetch();
            }}
            selection={selection}
            onChoose={(field) => {
              choose(field, "list");
            }}
            onRevealed={revealed}
            decisions={decide.decisions}
            readOnlyNote={!decide.can && !confirmed}
            onShowType={(shownPage, segmentId) => {
              setPage(shownPage);
              setLine(segmentId);
            }}
          />
        </div>
      </div>
      {demo ? (
        <div className="flex flex-col items-start gap-2">
          <p className="fs-14 text-muted-foreground">{t("found.demoNote")}</p>
          <Button
            type="button"
            onClick={onDemo}
            className="pointer-coarse:h-11"
          >
            {t("readText.demoOpen")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
