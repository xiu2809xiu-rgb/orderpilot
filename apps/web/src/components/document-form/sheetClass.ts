/** A page is a column of its own; a form drawn inside another page (a demo) is not. */
export function sheetClass(headingLevel: 1 | 2 | undefined): string {
  return headingLevel === 2 ? "df-sheet dx-page" : "df-sheet dx-sheet dx-page";
}
