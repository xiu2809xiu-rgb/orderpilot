/** The part numbers that brought documents up, as printed, by the document's id. */
export type FoundParts = ReadonlyMap<string, readonly string[]>;

/** The parts of each document, in the order the rows came in. */
export function partsByDocument(
  rows: readonly { readonly documentId: string; readonly partNo: string }[],
): FoundParts {
  const parts = new Map<string, string[]>();
  for (const { documentId, partNo } of rows) {
    const own = parts.get(documentId);
    if (own === undefined) parts.set(documentId, [partNo]);
    else own.push(partNo);
  }
  return parts;
}
