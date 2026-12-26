import type { Candidate, ValueFinder } from "./po-rule-finder.js";
import { oneOf } from "./po-rule-finder.js";
import {
  wordsOf,
  type LabelMatcher,
  type RuleBoard,
  type RulePiece,
} from "./po-rule-pieces.js";
import type { TableResult } from "./po-rule-table.js";
import {
  COMPANY_ENDINGS,
  CURRENCY_CODES,
  TITLE_PHRASES,
} from "./po-rule-words.js";
import { ValueNormaliser } from "./value-normaliser.js";

// How the customer and the currency are found, for every type read by rule
// (A-2, ADR 0096). Moved out of the PO's reader unchanged: a PI, an invoice
// and a packing list name their customer and currency the way a PO does.

/** How far down page 1 a customer's own name may stand when it has no label. */
const TOP_ROWS = 8;
/** How far down page 1 the top-left piece is looked for, when nothing else names the customer. */
const LETTERHEAD_ROWS = 4;

/** Whether a text ends the way a company's name does ("Pvt Ltd", "LLC"). */
export function endsLikeCompany(text: string): boolean {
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

export const namesSpectra = (text: string): boolean =>
  /\bspectra\b/i.test(text);

export class PartyRules {
  private readonly normaliser = new ValueNormaliser();

  /** A candidate that is only "probable": a piece taken for what it looks like, not for what the page says it is. */
  probable(piece: RulePiece): Candidate {
    return {
      text: piece.text,
      ids: [piece.id],
      at: piece,
      certainty: "probable",
      key: piece.text.toLowerCase(),
    };
  }

  /**
   * The customer's name: its label; else the first piece in the top rows of
   * page 1 that ends like a company; else the top-left piece that is not a
   * document's title. Never the supplier, and without a label it is only
   * "probable".
   */
  customerOf(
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
   * The currency: its label; else a known code in a column heading or in a
   * total's label. `distinct` is every code the document prints in those
   * places, so that a second one can be warned about.
   */
  currencyOf(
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
}
