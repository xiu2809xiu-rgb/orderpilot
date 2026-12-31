import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { FieldBoxes } from "./FieldBoxes";
import type { FoundField } from "./foundFields";
import { LineBox } from "./LineBox";
import { PageView } from "./pdf/PageView";
import { SheetSummary } from "./SheetSummary";
import { isPictureName, isSheetName } from "./uploadRules";
import type { Selection } from "./useFieldSelection";
import type { ShownLine } from "./useShownLine";

/**
 * The page's side of the review: the page itself with a box on every field
 * found, and the box of the one line somebody asked to see. A spreadsheet or
 * CSV has nothing to draw, so its sheets are shown by their counts, with no
 * boxes (ADR 0082). The boxes a vision model placed are padded, since they are
 * approximate (ADR 0085): on every page of a picture, and on the pages of a PDF
 * that the model read.
 */
export function FoundPage({
  documentId,
  name,
  total,
  result,
  page,
  onPage,
  selection,
  line,
  onChoose,
  onRevealed,
  onLineRevealed,
}: {
  documentId: string;
  name: string;
  /** How many pages it has, or sheets for a spreadsheet or CSV. */
  total: number;
  result: DocumentsFields200Data | undefined;
  page: number;
  onPage: (page: number) => void;
  selection: Selection | null;
  /** The line of text whose box is drawn, or null. */
  line: ShownLine | null;
  onChoose: (field: FoundField) => void;
  onRevealed: (what: "box", n: number) => void;
  onLineRevealed: () => void;
}) {
  // The same ask as the page's own: asked once, shared by the query cache.
  const layout = useDocumentsPages(documentId).data?.data.pages ?? [];
  if (isSheetName(name)) {
    return <SheetSummary documentId={documentId} name={name} sheets={total} />;
  }
  const picture = isPictureName(name);
  const fields = result?.fields ?? [];
  const drawsBoxes = fields.length > 0 || Boolean(result?.modelRead);
  return (
    <PageView
      documentId={documentId}
      name={name}
      total={total}
      page={page}
      onPage={onPage}
      layer={
        drawsBoxes
          ? (pageNo) => {
              const shown = layout.find((p) => p.pageNo === pageNo);
              return (
                <>
                  <FieldBoxes
                    fields={fields}
                    pageNo={pageNo}
                    selection={selection}
                    approximate={picture || shown?.readBy === "MODEL"}
                    onChoose={onChoose}
                    onRevealed={onRevealed}
                  />
                  <LineBox
                    page={shown}
                    line={line}
                    onRevealed={onLineRevealed}
                  />
                </>
              );
            }
          : undefined
      }
    />
  );
}
