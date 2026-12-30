/** What decides which lines of a document count: how many were read, which a field names, and which a person marked "Not a line". */
export interface ReadLines {
  readonly lineCount: number;
  readonly fields: readonly { readonly lineIndex: number | null }[];
  readonly droppedLines: readonly number[];
}

/** The indexes of the lines a person kept, from the top of the document down. */
export function keptLineIndexes(read: ReadLines): number[] {
  const indexes = new Set<number>();
  for (let line = 0; line < read.lineCount; line++) indexes.add(line);
  for (const { lineIndex } of read.fields) {
    if (lineIndex !== null) indexes.add(lineIndex);
  }
  for (const line of read.droppedLines) indexes.delete(line);
  return [...indexes].sort((a, b) => a - b);
}
