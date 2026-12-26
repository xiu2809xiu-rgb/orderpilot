import type {
  DocumentValueKind,
  PoDocumentModelWarning,
} from "@orderpilot/shared";
import type { ModelCell, PoModelAnswer } from "./po-model-schema.js";
import type { PromptPage } from "./po-prompt-parser.js";
import {
  oneOf,
  ValueFinder,
  type Candidate,
  type TableEdge,
} from "./po-rule-finder.js";
import { LabelMatcher, RuleBoard, wordsOf } from "./po-rule-pieces.js";
import {
  PoRuleTable,
  type TableCell,
  type TableLine,
  type TableResult,
} from "./po-rule-table.js";
import {
  LETTER_CLOSINGS,
  OTHER_TITLES,
  type LabelTarget,
} from "./po-rule-words.js";
import { endsLikeCompany, PartyRules } from "./rule-parties.js";
import { PO_VOCABULARY } from "./rule-vocabulary.js";

// The Mock AI reads a PO by rules. It is given what a model is given: the
// pieces of the pages, each with its row, its left edge and its text. It looks
// nothing up, so no file, name or order can steer it, and it answers in the
// shape of a model's answer: the assembler of ADR 0078 reads each value again
// from the page and judges it exactly as it judges a model's.

/** The first rows of page 1 that can hold another document's title. */
const TITLE_ROWS = 5;
const TITLE_WORDS = 5;

const cellOf = (found: Candidate | null): ModelCell =>
  found === null
    ? null
    : { text: found.text, at: [...found.ids], certainty: found.certainty };

const tableCell = (cell: TableCell | null): ModelCell =>
  cell === null
    ? null
    : { text: cell.text, at: [...cell.ids], certainty: cell.certainty };

const lineOf = (line: TableLine) => ({
  partNumber: tableCell(line.part),
  description: tableCell(line.description),
  quantity: tableCell(line.quantity),
  unitPrice: tableCell(line.unitPrice),
  amount: tableCell(line.amount),
});

export class PoRuleReader {
  private readonly parties = new PartyRules();

  read(pages: readonly PromptPage[]): PoModelAnswer {
    const board = new RuleBoard(pages);
    const labels = new LabelMatcher(board, PO_VOCABULARY);
    const table = new PoRuleTable(board, labels, PO_VOCABULARY).find();
    const finder = new ValueFinder(
      board,
      labels,
      (page, row) =>
        table.ranges.some(
          (r) => r.page === page && row >= r.from && row <= r.to,
        ),
      this.topOf(table),
      PO_VOCABULARY,
    );
    const scalar = (target: LabelTarget, kind: DocumentValueKind): ModelCell =>
      cellOf(oneOf(finder.scalar(target, kind)));
    const currency = this.parties.currencyOf(finder, board, labels, table);
    return {
      header: {
        customerName: cellOf(
          this.parties.customerOf(finder, board, labels, table),
        ),
        customerNumber: scalar("customerNumber", "text"),
        poNumber: scalar("poNumber", "text"),
        poDate: scalar("poDate", "date"),
        requiredDate: scalar("requiredDate", "date"),
        currency: cellOf(currency.found),
        incoterms: scalar("incoterms", "text"),
        paymentTerms: scalar("paymentTerms", "text"),
        billTo: cellOf(oneOf(finder.address("billTo"))),
        shipTo: cellOf(oneOf(finder.address("shipTo"))),
        buyerContact: cellOf(this.buyerOf(finder, board, labels)),
      },
      lines: table.lines.map(lineOf),
      totals: {
        subtotal: scalar("subtotal", "money"),
        tax: scalar("tax", "money"),
        freight: scalar("freight", "money"),
        total: scalar("total", "money"),
      },
      warnings: this.warningsOf(board, table, currency.distinct),
    };
  }

  private topOf(table: TableResult): TableEdge | null {
    const [first] = table.ranges;
    return first === undefined ? null : { page: first.page, row: first.from };
  }

  /**
   * The buyer: the label's value; else, in a letter, the name under its
   * closing words. A name is only "probable" there, because nothing on the
   * page says it is the buyer. The bill-to is not read the same way: the
   * letterhead address is not labelled as one (ADR 0078, notes).
   */
  private buyerOf(
    finder: ValueFinder,
    board: RuleBoard,
    labels: LabelMatcher,
  ): Candidate | null {
    const labelled = oneOf(finder.scalar("buyerContact", "text"));
    if (labelled !== null) return labelled;
    const closing = board.pieces.find(
      (p) =>
        wordsOf(p.text).length <= 3 &&
        LETTER_CLOSINGS.includes(
          wordsOf(p.text)
            .map((word) => word.w)
            .join(" "),
        ),
    );
    if (closing === undefined) return null;
    const name = board.below(closing, 2, 1)?.piece;
    if (name === undefined || labels.of(name) !== null) return null;
    const words = wordsOf(name.text);
    const isName =
      words.length >= 2 &&
      words.length <= 4 &&
      !/\d/.test(name.text) &&
      !endsLikeCompany(name.text);
    return isName ? this.parties.probable(name) : null;
  }

  private warningsOf(
    board: RuleBoard,
    table: TableResult,
    currencies: number,
  ): PoDocumentModelWarning[] {
    const warnings: PoDocumentModelWarning[] = [];
    if (this.looksLikeAnotherDocument(board)) warnings.push("not_a_po");
    if (currencies > 1) warnings.push("more_than_one_currency");
    if (table.tooMany) {
      warnings.push("too_many_lines");
    }
    return warnings;
  }

  /**
   * A short piece in the first rows of page 1 that starts like another
   * document's title (an invoice, a packing list), when none says "purchase
   * order".
   */
  private looksLikeAnotherDocument(board: RuleBoard): boolean {
    const [pageNo] = board.pageNumbers();
    if (pageNo === undefined) return false;
    const rows = board.rowsOf(pageNo).slice(0, TITLE_ROWS);
    const short = board.pieces
      .filter((p) => p.page === pageNo && rows.includes(p.row))
      .map((p) => wordsOf(p.text).map((word) => word.w))
      .filter((words) => words.length > 0 && words.length <= TITLE_WORDS)
      .map((words) => words.join(" "));
    const other = short.some((text) =>
      OTHER_TITLES.some((title) => text.startsWith(title)),
    );
    return other && !short.some((text) => text.includes("purchase order"));
  }
}
