import type { DocumentValueKind } from "@orderpilot/shared";
import { INVOICE_VOCABULARY } from "./invoice-rule-words.js";
import type { InvoiceModelAnswer } from "./invoice-wire-schema.js";
import { PI_VOCABULARY } from "./pi-rule-words.js";
import type { PiModelAnswer } from "./pi-wire-schema.js";
import type { ModelCell } from "./po-model-schema.js";
import type { PromptPage } from "./po-prompt-parser.js";
import { oneOf, ValueFinder, type Candidate } from "./po-rule-finder.js";
import { LabelMatcher, RuleBoard, type RulePiece } from "./po-rule-pieces.js";
import {
  PoRuleTable,
  type TableCell,
  type TableLine,
} from "./po-rule-table.js";
import type { LabelTarget } from "./po-rule-words.js";
import { endsLikeCompany, namesSpectra, PartyRules } from "./rule-parties.js";
import type { RuleVocabulary } from "./rule-vocabulary.js";

// The Mock AI reads a proforma invoice and an invoice by rules (A-2, ADR 0096),
// as the PO's rule reader reads a PO: it is given what a model is given, looks
// nothing up, and answers in the shape of a model's answer, and the assembler
// reads each value again from the page. Both price their lines as a PO does,
// so one class reads both with the vocabulary of the type. The bank box a PI
// prints is a set of captions in its vocabulary: it is never read as a field.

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

type Warning = PiModelAnswer["warnings"][number];

/** What the two types read the same way, once the vocabulary is chosen. */
interface Parts {
  readonly scalar: (target: LabelTarget, kind: DocumentValueKind) => ModelCell;
  readonly address: (target: "billTo" | "shipTo") => ModelCell;
  readonly customerName: ModelCell;
  readonly currency: ModelCell;
  readonly lines: ReturnType<typeof lineOf>[];
  readonly warnings: Warning[];
}

/** Whether a first line is a name rather than a street: letters, and no digit. */
const looksLikeName = (text: string): boolean =>
  !/\d/.test(text) && /\p{L}{3}/u.test(text);

/** Our papers name Spectra in their head, so further down it is the seller again and never the customer. */
const isOursAbove = (board: RuleBoard, { page, row }: RulePiece): boolean =>
  board.pieces.some(
    (piece) =>
      namesSpectra(piece.text) &&
      (piece.page < page || (piece.page === page && piece.row < row)),
  );

export class PricedRuleReader {
  private readonly parties = new PartyRules();

  /**
   * A paper that prints the customer under "Bill to" with no label of its own:
   * the first line of the block is the customer's name and the lines under it
   * are the address. A name that ends like a company is clear, any other is
   * only probable. The block's first line is never taken when it holds a digit,
   * because then it is a street and the block has no name.
   *
   * A vendor bills Spectra itself. That is never more than probable, because
   * the line beside a "Bill to" of ours can be the seller's.
   */
  private billTo(
    finder: ValueFinder,
    board: RuleBoard,
  ): {
    name: ModelCell;
    address: ModelCell;
  } {
    const block = oneOf(finder.address("billTo"));
    const lines = block?.text.split("\n") ?? [];
    const [first, ...rest] = lines;
    const isUs = first !== undefined && namesSpectra(first);
    if (
      block === null ||
      first === undefined ||
      (rest.length === 0 && !isUs) ||
      !looksLikeName(first) ||
      (isUs && isOursAbove(board, block.at)) ||
      block.ids.length !== lines.length
    ) {
      return { name: null, address: cellOf(block) };
    }
    return {
      name: {
        text: first,
        at: block.ids.slice(0, 1),
        certainty:
          endsLikeCompany(first) && !isUs ? block.certainty : "probable",
      },
      address:
        rest.length === 0
          ? cellOf(block)
          : {
              text: rest.join("\n"),
              at: block.ids.slice(1),
              certainty: block.certainty,
            },
    };
  }

  /** The customer a vendor's paper names with a label: Spectra itself. */
  private labelledUs(finder: ValueFinder, board: RuleBoard): ModelCell {
    for (const block of finder.address("customerName")) {
      const [name = ""] = block.text.split("\n");
      if (namesSpectra(name) && !isOursAbove(board, block.at)) {
        return {
          text: name,
          at: block.ids.slice(0, 1),
          certainty: "probable",
        };
      }
    }
    return null;
  }

  readPi(pages: readonly PromptPage[]): PiModelAnswer {
    const p = this.parts(pages, PI_VOCABULARY);
    return {
      header: {
        piNumber: p.scalar("piNumber", "text"),
        piDate: p.scalar("piDate", "date"),
        validUntil: p.scalar("validUntil", "date"),
        poNumber: p.scalar("poNumber", "text"),
        customerName: p.customerName,
        billTo: p.address("billTo"),
        shipTo: p.address("shipTo"),
        incoterms: p.scalar("incoterms", "text"),
        paymentTerms: p.scalar("paymentTerms", "text"),
        currency: p.currency,
      },
      lines: p.lines,
      totals: {
        subtotal: p.scalar("subtotal", "money"),
        tax: p.scalar("tax", "money"),
        freight: p.scalar("freight", "money"),
        total: p.scalar("total", "money"),
        amountDue: p.scalar("amountDue", "money"),
        balanceDue: p.scalar("balanceDue", "money"),
      },
      warnings: p.warnings,
    };
  }

  readInvoice(pages: readonly PromptPage[]): InvoiceModelAnswer {
    const p = this.parts(pages, INVOICE_VOCABULARY);
    return {
      header: {
        invoiceNumber: p.scalar("invoiceNumber", "text"),
        invoiceDate: p.scalar("invoiceDate", "date"),
        dueDate: p.scalar("dueDate", "date"),
        poNumber: p.scalar("poNumber", "text"),
        customerName: p.customerName,
        billTo: p.address("billTo"),
        shipTo: p.address("shipTo"),
        incoterms: p.scalar("incoterms", "text"),
        paymentTerms: p.scalar("paymentTerms", "text"),
        currency: p.currency,
      },
      lines: p.lines,
      totals: {
        subtotal: p.scalar("subtotal", "money"),
        tax: p.scalar("tax", "money"),
        freight: p.scalar("freight", "money"),
        total: p.scalar("total", "money"),
      },
      warnings: p.warnings,
    };
  }

  private parts(
    pages: readonly PromptPage[],
    vocabulary: RuleVocabulary,
  ): Parts {
    const board = new RuleBoard(pages);
    const labels = new LabelMatcher(board, vocabulary);
    const table = new PoRuleTable(board, labels, vocabulary).find();
    const [first] = table.ranges;
    const finder = new ValueFinder(
      board,
      labels,
      (page, row) =>
        table.ranges.some(
          (r) => r.page === page && row >= r.from && row <= r.to,
        ),
      first === undefined ? null : { page: first.page, row: first.from },
      vocabulary,
    );
    const currency = this.parties.currencyOf(finder, board, labels, table);
    const warnings: Warning[] = [];
    if (currency.distinct > 1) warnings.push("more_than_one_currency");
    if (table.tooMany) warnings.push("too_many_lines");
    const billTo = this.billTo(finder, board);
    const labelled = oneOf(
      finder
        .scalar("customerName", "text")
        .filter((c) => !namesSpectra(c.text)),
    );
    return {
      scalar: (target, kind) => cellOf(oneOf(finder.scalar(target, kind))),
      address: (target) =>
        target === "billTo" && labelled === null
          ? billTo.address
          : cellOf(oneOf(finder.address(target))),
      customerName:
        labelled !== null
          ? cellOf(labelled)
          : (billTo.name ??
            this.labelledUs(finder, board) ??
            cellOf(this.parties.customerOf(finder, board, labels, table))),
      currency: cellOf(currency.found),
      lines: table.lines.map(lineOf),
      warnings,
    };
  }
}
