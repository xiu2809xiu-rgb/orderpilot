import { useTranslation } from "react-i18next";
import { BlockLines } from "@/components/common/BlockLines";
import { Button } from "@/components/ui/button";
import { useDocumentsPages } from "@/lib/api/generated/endpoints/documents/documents";

/**
 * What was read from a spreadsheet or CSV, sheet by sheet, and not drawn: a
 * sheet has no page to show. Each sheet is its size in rows and columns and
 * how many cells hold text; the pages route says where each cell is and never
 * what it holds, as it does for a PDF. For a sheet the page's width is its
 * columns and its height its rows (ADR 0082). How many sheets there are is
 * known before that, so each has its line from the start.
 */
export function SheetSummary({
  documentId,
  name,
  sheets,
}: {
  documentId: string;
  name: string;
  /** How many there are, from the document's own counts. */
  sheets: number;
}) {
  const { t } = useTranslation("directions-intake");
  const pages = useDocumentsPages(documentId);
  if (pages.isError) {
    return (
      <div className="flex flex-wrap items-center gap-s2">
        <p role="alert" className="fs-14 text-destructive">
          {t("sheetView.failed")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void pages.refetch()}
          className="pointer-coarse:h-11"
        >
          {t("sheetView.retry")}
        </Button>
      </div>
    );
  }
  if (!pages.data) {
    return (
      <div role="status" aria-label={t("sheetView.loading")}>
        <BlockLines
          lines={Array.from({ length: sheets }, () => "h-5 w-72 max-w-full")}
        />
      </div>
    );
  }
  return (
    <ul
      aria-label={t("sheetView.region", { name })}
      className="fs-14 flex flex-col gap-1 text-foreground"
    >
      {pages.data.data.pages.map((sheet) => (
        <li key={sheet.pageNo} className="numeral">
          {t("sheetView.sheet", {
            number: sheet.pageNo,
            cells: t("sheetView.cells", { count: sheet.segments.length }),
            rows: t("sheetView.rows", { count: sheet.heightPt }),
            columns: t("sheetView.columns", { count: sheet.widthPt }),
          })}
        </li>
      ))}
    </ul>
  );
}
