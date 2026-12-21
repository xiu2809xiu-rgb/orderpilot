import {
  PO_DOCUMENT_HEADER_KEYS,
  PO_DOCUMENT_LINE_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
  type PoDocumentFieldKey,
} from "@orderpilot/shared";
import type { CheckCap } from "./confidence-scorer.js";
import type { ModelCell, PoModelAnswer } from "./po-model-schema.js";
import { plainText } from "./prompt-text.js";
import type { ReadPage } from "./segment-index.js";

const HIDDEN_WITH_TEXT = /[\p{L}\p{N}]/u;

export interface Cell {
  readonly key: PoDocumentFieldKey;
  readonly lineIndex: number | null;
  readonly cell: ModelCell;
}

const lineKey = (
  key: (typeof PO_DOCUMENT_LINE_KEYS)[number],
): PoDocumentFieldKey => `lines.${key}`;

export const isPrinted = (cell: ModelCell): cell is NonNullable<ModelCell> =>
  cell !== null && plainText(cell.text) !== "";

/** The cells of the answer in reading order, the empty lines dropped and the rest numbered from 0. */
export function cellsOf(answer: PoModelAnswer): {
  cells: Cell[];
  lines: number;
} {
  const kept = answer.lines.filter((line) =>
    PO_DOCUMENT_LINE_KEYS.some((key) => isPrinted(line[key])),
  );
  const cells: Cell[] = [
    ...PO_DOCUMENT_HEADER_KEYS.map((key) => ({
      key,
      lineIndex: null,
      cell: answer.header[key],
    })),
    ...kept.flatMap((line, lineIndex) =>
      PO_DOCUMENT_LINE_KEYS.map((key) => ({
        key: lineKey(key),
        lineIndex,
        cell: line[key],
      })),
    ),
    ...PO_DOCUMENT_TOTAL_KEYS.map((key) => ({
      key,
      lineIndex: null,
      cell: answer.totals[key],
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
