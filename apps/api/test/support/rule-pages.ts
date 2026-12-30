import type { PayeeIssuer } from "@orderpilot/shared";
import type {
  IndexedPage,
  Segment,
  SegmentFlag,
} from "../../src/modules/documents/domain/text-layer.js";
import { InvoiceExtractionAssembler } from "../../src/modules/documents/domain/extraction/invoice-extraction.js";
import type { InvoiceModelAnswer } from "../../src/modules/documents/domain/extraction/invoice-wire-schema.js";
import { PiExtractionAssembler } from "../../src/modules/documents/domain/extraction/pi-extraction.js";
import type { PiModelAnswer } from "../../src/modules/documents/domain/extraction/pi-wire-schema.js";
import { PricedRuleReader } from "../../src/modules/documents/domain/extraction/priced-rule-reader.js";
import { PackingListExtractionAssembler } from "../../src/modules/documents/domain/extraction/packing-list-extraction.js";
import { PackingListRuleReader } from "../../src/modules/documents/domain/extraction/packing-list-rule-reader.js";
import type { PackingListModelAnswer } from "../../src/modules/documents/domain/extraction/packing-list-wire-schema.js";
import { PoExtractionAssembler } from "../../src/modules/documents/domain/extraction/po-extraction.js";
import type { PoExtractionOutcome } from "../../src/modules/documents/domain/extraction/po-extraction.js";
import type { PoModelAnswer } from "../../src/modules/documents/domain/extraction/po-model-schema.js";
import {
  PoPromptParser,
  type PromptPage,
} from "../../src/modules/documents/domain/extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "../../src/modules/documents/domain/extraction/po-prompt.js";
import { PoRuleReader } from "../../src/modules/documents/domain/extraction/po-rule-reader.js";

// Hand-made pages for the rule reader: rows of pieces, each with the left edge
// the reader is shown in whole percent and its text. Nothing here comes from a
// generator or a file, so a test can lay out a PO the way no generator would.
// The data is synthetic.

/** A piece: its left edge in percent, its text, and "hidden" for text nobody can see. */
export type RulePieceSpec = readonly [
  x: number,
  text: string,
  hidden?: "hidden",
];
export type RuleRowSpec = readonly RulePieceSpec[];

const ROW_HEIGHT = 0.04;
const HIDDEN: SegmentFlag = { flag: "hidden", reason: "white_text" };

/** One page of rows. The ids run across the pages, as a real read's do. */
export function rulePages(
  ...pages: readonly (readonly RuleRowSpec[])[]
): IndexedPage[] {
  let next = 1;
  return pages.map((rows, at) => {
    const segments: Segment[] = rows.flatMap((row, rowAt) =>
      row.map(([x, text, hidden]): Segment => {
        const id = `s${String(next++)}`;
        return {
          id,
          row: rowAt,
          text,
          box: [x / 100, 0.05 + rowAt * ROW_HEIGHT, 0.008 * text.length, 0.02],
          fontSize: 10,
          flags: hidden === undefined ? [] : [HIDDEN],
        };
      }),
    );
    return {
      pageNo: at + 1,
      widthPt: 595.28,
      heightPt: 841.89,
      rotation: 0,
      characters: segments.reduce((sum, s) => sum + s.text.length, 0),
      segments,
    };
  });
}

/** The pages as the Mock AI is given them: the text a model would be shown, read back into rows and pieces. */
export function promptPagesOf(pages: readonly IndexedPage[]): PromptPage[] {
  const shown = new PoPromptRenderer().render(pages);
  if (!shown.ok) throw new Error(`Not rendered: ${shown.reason}`);
  return new PoPromptParser().parse(shown.text);
}

/** The answer of the rule reader, read as it is in the Mock AI. */
export function ruleAnswerOf(pages: readonly IndexedPage[]): PoModelAnswer {
  return new PoRuleReader().read(promptPagesOf(pages));
}

/** The rule reader's answer, judged by the assembler of ADR 0078 as a model's answer is. */
export function ruleReading(pages: readonly IndexedPage[]): {
  answer: PoModelAnswer;
  outcome: Extract<PoExtractionOutcome, { ok: true }>;
} {
  const answer = ruleAnswerOf(pages);
  const outcome = new PoExtractionAssembler().assemble(answer, pages);
  if (!outcome.ok) throw new Error(`Not assembled: ${outcome.reason}`);
  return { answer, outcome };
}

/** How a reading compares with what the page truly prints, by field id. */
export interface Judgement {
  /** A value that is not the printed one, given at 0.9 or more: the one fault that must never happen. */
  readonly wrongAtNinety: string[];
  /** A value for a field the page does not print. */
  readonly invented: string[];
  /** A printed field with no value, or another one. */
  readonly missed: string[];
}

export function judge(
  outcome: Extract<PoExtractionOutcome, { ok: true }>,
  printed: Readonly<Record<string, string>>,
): Judgement {
  const given = new Map(outcome.fields.map((f) => [f.id, f]));
  const truth = new Map(Object.entries(printed));
  const wrongAtNinety = outcome.fields
    .filter(
      (f) =>
        f.value !== null && f.confidence >= 0.9 && truth.get(f.id) !== f.value,
    )
    .map((f) => f.id);
  const invented = outcome.fields
    .filter((f) => f.value !== null && !truth.has(f.id))
    .map((f) => f.id);
  const missed = [...truth.entries()]
    .filter(([id, value]) => given.get(id)?.value !== value)
    .map(([id]) => id);
  return { wrongAtNinety, invented, missed };
}

/** The packing list's rule reader's answer, judged by the same assembler as a model's. */
export function packingListReading(pages: readonly IndexedPage[]): {
  answer: PackingListModelAnswer;
  outcome: Extract<PoExtractionOutcome, { ok: true }>;
} {
  const answer = new PackingListRuleReader().read(promptPagesOf(pages));
  const outcome = new PackingListExtractionAssembler().assemble(answer, pages);
  if (!outcome.ok) throw new Error(`Not assembled: ${outcome.reason}`);
  return { answer, outcome };
}

/** The proforma invoice rule reader's answer, judged by the same assembler as a model's answer is. */
export function piReading(
  pages: readonly IndexedPage[],
  issuer?: PayeeIssuer,
): {
  answer: PiModelAnswer;
  outcome: Extract<PoExtractionOutcome, { ok: true }>;
} {
  const answer = new PricedRuleReader().readPi(promptPagesOf(pages));
  const outcome = new PiExtractionAssembler().assemble(answer, pages, issuer);
  if (!outcome.ok) throw new Error(`Not assembled: ${outcome.reason}`);
  return { answer, outcome };
}

/** The invoice rule reader's answer, judged by the same assembler as a model's answer is. */
export function invoiceReading(pages: readonly IndexedPage[]): {
  answer: InvoiceModelAnswer;
  outcome: Extract<PoExtractionOutcome, { ok: true }>;
} {
  const answer = new PricedRuleReader().readInvoice(promptPagesOf(pages));
  const outcome = new InvoiceExtractionAssembler().assemble(answer, pages);
  if (!outcome.ok) throw new Error(`Not assembled: ${outcome.reason}`);
  return { answer, outcome };
}
