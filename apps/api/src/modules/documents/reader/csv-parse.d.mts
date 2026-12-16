export interface CsvLimits {
  readonly maxRows: number;
  readonly maxColumns: number;
  /** The most characters one record may hold, quotes and line breaks inside it included. */
  readonly maxRowChars: number;
}

export type CsvParsed =
  | { readonly rows: string[][] }
  | { readonly exceeded: "rows" | "columns" | "row_chars" }
  | { readonly unterminated: true };

export function parseCsv(text: string, limits: CsvLimits): CsvParsed;
