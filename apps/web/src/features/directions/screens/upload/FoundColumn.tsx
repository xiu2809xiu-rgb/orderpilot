import type { ReactNode } from "react";
import { asksToBePaid, isReadable } from "@orderpilot/shared";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { DocumentTypeCard } from "./DocumentTypeCard";
import { FieldsEmpty, FieldsFailed, FieldsLoading } from "./FieldsState";
import { FieldsProgress } from "./FieldsProgress";
import type { FoundField } from "./foundFields";
import { FoundFieldList } from "./FoundFieldList";
import { FoundLines } from "./FoundLines";
import { ConfirmDocument } from "./ConfirmDocument";
import { PayeeCard, type PayeeQuestion } from "./PayeeCard";
import { ReadAsNote } from "./ReadAsNote";
import { useTranslation } from "react-i18next";
import { droppedLines, type Progress, type Running } from "./reviewState";
import { effectiveType, type RowReview } from "./reviewTypes";
import type { Selection } from "./useFieldSelection";

/** What a person who may decide gets beside the list. Absent, the list is only read. */
export interface Decisions {
  progress: Progress;
  running: Running;
  rowReview: (field: FoundField) => RowReview | undefined;
  onDrop: (lineIndex: number) => void;
  onRestore: (lineIndex: number) => void;
  onConfirm: () => void;
  /** The words of a refusal of a line, and of the document. Null when there is none. */
  lineRefusal: ReactNode;
  documentRefusal: ReactNode;
}

/**
 * The right-hand side of the review: the fields, or why there are none. With
 * decisions it adds the count of what is left above the list, and the lines
 * and Confirm the document at its end. Without them (a role that may not
 * decide, or a confirmed document) it is the same list, read only, and a role
 * that may not decide is told who does.
 */
export function FoundColumn({
  documentId,
  query,
  result,
  waiting,
  retry,
  selection,
  onChoose,
  onRevealed,
  toCheck,
  decisions,
  readOnlyNote,
  payee,
  confirmed,
  onShow,
}: {
  documentId: string;
  query: { isError: boolean; error: unknown };
  result: DocumentsFields200Data | undefined;
  /** Something that stands above the list is on its way, for the first time. */
  waiting: boolean;
  retry: () => void;
  selection: Selection | null;
  onChoose: (field: FoundField) => void;
  onRevealed: (what: "row", n: number) => void;
  /** How many of the fields to check first nobody has decided yet. */
  toCheck: number;
  decisions: Decisions | null;
  readOnlyNote: boolean;
  /** Who a proforma invoice asks to be paid, and whether a person has that answer open. */
  payee: PayeeQuestion;
  confirmed: boolean;
  /** Turns the page to where the type, or a bank detail, was read from. Absent for a file that draws no page. */
  onShow?: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  if (query.isError)
    return <FieldsFailed error={query.error} onRetry={retry} />;
  if (!result || waiting) return <FieldsLoading />;
  // The fields are served only while the type to act on is the type they were read as, so that type is the one that stands.
  const readType = result.classification
    ? effectiveType(result.classification)
    : "CUSTOMER_PO";
  // The type comes first: it is the first thing a person decides, and the fields below are read as that type.
  const typeCard = result.classification ? (
    <div className="mb-3">
      <DocumentTypeCard
        documentId={documentId}
        documentVersion={result.documentVersion}
        classification={result.classification}
        canDecide={decisions !== null}
        fieldsMissing={false}
        readAs={isReadable(readType) ? readType : null}
        notAPo={result.warnings.includes("not_a_po")}
        onShow={onShow}
      />
    </div>
  ) : null;
  if (result.fields.length === 0)
    return (
      <>
        {typeCard}
        <FieldsEmpty />
      </>
    );
  const asked = asksToBePaid(result.classification?.decision?.type ?? null);
  return (
    <>
      {typeCard}
      {asked ? (
        <div className="mb-3">
          <PayeeCard
            documentId={documentId}
            documentVersion={result.documentVersion}
            question={payee}
            canDecide={decisions !== null}
            confirmed={confirmed}
            onShow={onShow}
          />
        </div>
      ) : null}
      {decisions ? (
        <div className="mb-3">
          <FieldsProgress progress={decisions.progress} />
        </div>
      ) : readOnlyNote ? (
        <p className="fs-14 mb-3 text-muted-foreground">
          {t("found.noDecide")}
        </p>
      ) : null}
      <ReadAsNote type={readType} fields={result.fields} />
      <FoundFieldList
        fields={result.fields}
        selection={selection}
        onChoose={onChoose}
        onRevealed={onRevealed}
        toCheck={toCheck}
        dropped={droppedLines(result.lineStates)}
        rowReview={decisions?.rowReview}
      >
        <FoundLines
          fields={result.fields}
          lineStates={result.lineStates}
          running={decisions?.running ?? null}
          onDrop={decisions?.onDrop}
          onRestore={decisions?.onRestore}
        />
        {decisions?.lineRefusal ? (
          <div className="border-t border-border px-3 py-2">
            {decisions.lineRefusal}
          </div>
        ) : null}
        {decisions ? (
          <ConfirmDocument
            progress={decisions.progress}
            warnings={result.warnings}
            running={decisions.running}
            refusal={decisions.documentRefusal}
            onConfirm={decisions.onConfirm}
          />
        ) : null}
      </FoundFieldList>
    </>
  );
}
