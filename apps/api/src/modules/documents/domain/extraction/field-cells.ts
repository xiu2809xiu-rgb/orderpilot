import type { DocumentFieldKey, DocumentFieldSet } from "@orderpilot/shared";
import type { CheckCap } from "./confidence-scorer.js";
import type { ModelCell } from "./po-model-schema.js";
import { plainText } from "./prompt-text.js";
import type { ReadPage } from "./segment-index.js";
import type { FieldsAnswer } from "./set-answer.js";

const HIDDEN_WITH_TEXT = /[\p{L}\p{N}]/u;

export interface Cell {
  readonly key: DocumentFieldKey;
  readonly lineIndex: number | null;
  readonly cell: ModelCell;
}

export const isPrinted = (cell: ModelCell): cell is NonNullable<ModelCell> =>
  cell !== null && plainText(cell.text) !== "";

/** A key the answer does not hold reads as not printed: the schema decides what an answer holds, not this lookup. */
const cellAt = (
  group: Readonly<Record<string, ModelCell>>,
  key: string,
): ModelCell => group[key] ?? null;

const LINE_PREFIX = "lines.";
/** "lines.quantity" is "quantity" in a model's answer. */
const answerKeyOf = (key: DocumentFieldKey): string =>
  key.slice(LINE_PREFIX.length);

/**
 * The cells of the answer in reading order, by the keys of the set, the empty
 * lines dropped and the rest numbered from 0.
 */
export function cellsOf(
  set: DocumentFieldSet,
  answer: FieldsAnswer,
): {
  cells: Cell[];
  lines: number;
} {
  const kept = answer.lines.filter((line) =>
    set.lineFieldKeys.some((key) => isPrinted(cellAt(line, answerKeyOf(key)))),
  );
  const cells: Cell[] = [
    ...set.headerKeys.map((key) => ({
      key,
      lineIndex: null,
      cell: cellAt(answer.header, key),
    })),
    ...kept.flatMap((line, lineIndex) =>
      set.lineFieldKeys.map((key) => ({
        key,
        lineIndex,
        cell: cellAt(line, answerKeyOf(key)),
      })),
    ),
    ...set.totalKeys.map((key) => ({
      key,
      lineIndex: null,
      cell: cellAt(answer.totals, key),
    })),
  ];
  return { cells, lines: kept.length };
}

/**
 * Caps that cover every field of the document. Text in a document can steer a
 * model's certainty word, and hidden or instruction-like text is the sign of
 * it, so these leave no field certain (ADR 0078, decision 8).
 */
export function documentCapsOf(
  pages: readonly ReadPage[],
  flagged: ReadonlySet<string>,
): CheckCap[] {
  const hiddenText = pages.some((p) =>
    p.segments.some(
      (s) =>
        s.flags.some((f) => f.flag === "hidden") &&
        HIDDEN_WITH_TEXT.test(s.text),
    ),
  );
  const modelReadPage = pages.some((p) =>
    p.segments.some((s) => s.flags.some((f) => f.flag === "model_read")),
  );
  return [
    ...(hiddenText ? (["document_hidden_text"] as const) : []),
    ...(flagged.size > 0 ? (["document_instruction_text"] as const) : []),
    ...(modelReadPage ? (["text_read_by_model"] as const) : []),
  ];
}
