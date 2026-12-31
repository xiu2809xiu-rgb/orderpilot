import type { TFunction } from "i18next";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";

export type ReadCounts = NonNullable<DocumentsRead200Data["counts"]>;

/** "Read 2 pages and 143 pieces of text", or the sheets and cells of a spreadsheet or CSV (ADR 0082). */
export function readSentence(
  { pages, segments }: ReadCounts,
  sheet: boolean,
  t: TFunction<"directions-intake">,
): string {
  return sheet
    ? t("readText.doneSheets", {
        sheets: t("readText.sheets", { count: pages }),
        cells: t("readText.cells", { count: segments }),
      })
    : t("readText.done", {
        pages: t("readText.pages", { count: pages }),
        pieces: t("readText.pieces", { count: segments }),
      });
}
