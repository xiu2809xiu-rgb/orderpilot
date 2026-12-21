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
import {
  LabelMatcher,
  RuleBoard,
  wordsOf,
  type RulePiece,
} from "./po-rule-pieces.js";
import {
  PoRuleTable,
  type TableCell,
  type TableLine,
  type TableResult,
} from "./po-rule-table.js";
import {
  COMPANY_ENDINGS,
  CURRENCY_CODES,
  LETTER_CLOSINGS,
  OTHER_TITLES,
  TITLE_PHRASES,
  type LabelTarget,
} from "./po-rule-words.js";
import { ValueNormaliser } from "./value-normaliser.js";

// The Mock AI reads a PO by rules. It is given what a model is given: the
// pieces of the pages, each with its row, its left edge and its text. It looks
// nothing up, so no file, name or order can steer it, and it answers in the
// shape of a model's answer: the assembler of ADR 0078 reads each value again
// from the page and judges it exactly as it judges a model's.

/** How far down page 1 a customer's own name may stand when it has no label. */
const TOP_ROWS = 8;
/** How far down page 1 the top-left piece is looked for, when nothing else names the customer. */
const LETTERHEAD_ROWS = 4;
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

/** Whether a text ends the way a company's name does ("Pvt Ltd", "LLC"). */
function endsLikeCompany(text: string): boolean {
  const words = wordsOf(text).map((word) => word.w);
  const last = words[words.length - 1];
  return (
    words.length >= 2 && last !== undefined && COMPANY_ENDINGS.includes(last)
  );
}

function isTitle(text: string): boolean {
  const words = wordsOf(text)
    .map((word) => word.w)
    .join(" ");
  return (
    wordsOf(text).length <= 6 &&
    TITLE_PHRASES.some((phrase) => words.includes(phrase))
  );
}

const namesSpectra = (text: string): boolean => /\bspectra\b/i.test(text);

export class PoRuleReader {
  private readonly normaliser = new ValueNormaliser();

  read(pages: readonly PromptPage[]): PoModelAnswer {
    const board = new RuleBoard(pages);
    const labels = new LabelMatcher(board);
    const table = new PoRuleTable(board, labels).find();
    const finder = new ValueFinder(
      board,
      labels,
      (page, row) =>
        table.ranges.some(
          (r) => r.page === page && row >= r.from && row <= r.to,
        ),
      this.topOf(table),
    );
    const scalar = (target: LabelTarget, kind: DocumentValueKind): ModelCell =>
      cellOf(oneOf(finder.scalar(target, kind)));
    const currency = this.currencyOf(finder, board, labels, table);
    return {
      header: {
        customerName: cellOf(this.customerOf(finder, board, labels, table)),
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
   * The customer's name: its label; else the first piece in the top rows of
   * page 1 that ends like a company; else the top-left piece that is not a
   * document's title. Never the supplier, and without a label it is only
   * "probable".
   */
  private customerOf(
    finder: ValueFinder,
    board: RuleBoard,
    labels: LabelMatcher,
    table: TableResult,
  ): Candidate | null {
    const labelled = finder
      .scalar("customerName", "text")
      .filter((c) => !namesSpectra(c.text));
    const named = oneOf(labelled);
    if (named !== null) return named;
    const [pageNo] = board.pageNumbers();
    if (pageNo === undefined) return null;
    const supplier = finder.supplierPieceIds();
    const rows = board.rowsOf(pageNo).slice(0, TOP_ROWS);
    const inTop = board.pieces.filter(
      (p) =>
        p.page === pageNo &&
        rows.includes(p.row) &&
        !table.ranges.some(
          (r) => r.page === p.page && p.row >= r.from && p.row <= r.to,
        ) &&
        labels.of(p) === null &&
        !supplier.has(p.id) &&
        !namesSpectra(p.text) &&
        !isTitle(p.text),
    );
    const company = inTop.find((p) => endsLikeCompany(p.text));
    const letterhead = rows.slice(0, LETTERHEAD_ROWS);
    const found =
      company ??
      inTop.find(
        (p) =>
          letterhead.includes(p.row) &&
          !/\d/.test(p.text) &&
          (p.text.match(/\p{L}/gu)?.length ?? 0) >= 3,
      );
    return found === undefined ? null : this.probable(found);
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
    return isName ? this.probable(name) : null;
  }

  private probable(piece: RulePiece): Candidate {
    return {
      text: piece.text,
      ids: [piece.id],
      at: piece,
      certainty: "probable",
      key: piece.text.toLowerCase(),
    };
  }

  /**
   * The currency: its label; else a known code in a column heading or in a
   * total's label. `distinct` is every code the document prints in those
   * places, so that a second one can be warned about.
   */
  private currencyOf(
    finder: ValueFinder,
    board: RuleBoard,
    labels: LabelMatcher,
    table: TableResult,
  ): { found: Candidate | null; distinct: number } {
    const labelled = finder.scalar("currency", "currency");
    const fromHeadings = table.codes.flatMap(({ code, id }) => {
      const piece = board.pieces.find((p) => p.id === id);
      return piece === undefined ? [] : [{ code, piece }];
    });
    const fromTotals = board.pieces.flatMap((piece) => {
      const code = labels.of(piece)?.code ?? null;
      return code === null ? [] : [{ code, piece }];
    });
    const printed = [...fromHeadings, ...fromTotals].filter(({ code }) =>
      CURRENCY_CODES.includes(code.toLowerCase()),
    );
    const byCode = printed.map(({ code, piece }): Candidate => ({
      text: code,
      ids: [piece.id],
      at: piece,
      certainty: "probable",
      key: code,
    }));
    const values = labelled.map((c) => {
      const read = this.normaliser.read("currency", c.text);
      return read.ok ? read.value : c.text;
    });
    const distinct = new Set([...values, ...printed.map((p) => p.code)]).size;
    const found = oneOf(labelled.length > 0 ? labelled : byCode);
    return { found, distinct };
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
