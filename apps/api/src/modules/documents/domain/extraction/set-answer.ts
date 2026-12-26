import type { ModelCell } from "./po-model-schema.js";

// The shape of what a model answers for any readable type (A-2, ADR 0096): a
// header, item lines, totals and warnings, every cell the PO's ModelCell. Each
// type's schema is written out key by key (po-model-schema.ts says why), and
// the assembler reads any of them through this shape.

export interface SetAnswer<
  Header extends object,
  Line extends object,
  Total extends object,
  Warning extends string,
> {
  readonly header: Header;
  readonly lines: readonly Line[];
  readonly totals: Total;
  readonly warnings: readonly Warning[];
}

/** An answer as the assembler reads it: any set's keys, looked up by the set's own lists. */
export type FieldsAnswer = SetAnswer<
  Readonly<Record<string, ModelCell>>,
  Readonly<Record<string, ModelCell>>,
  Readonly<Record<string, ModelCell>>,
  string
>;
