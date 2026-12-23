import {
  CURRENCY_CODES,
  UNIT_WORDS,
  type ColumnKind,
  type HeadingWord,
} from "./po-rule-words.js";
import {
  PO_VOCABULARY,
  type LineCell,
  type RuleVocabulary,
} from "./rule-vocabulary.js";
import {
  wordsOf,
  type LabelMatcher,
  type RuleBoard,
  type RulePiece,
} from "./po-rule-pieces.js";
import { readMoney } from "./read-number.js";

// The item table, found first: its heading row, its columns, and one line for
// each row that has a quantity. The reader never looks at the cells of a
// value it was not shown: a column it does not know is read and dropped.

export interface TableCell {
  readonly text: string;
  readonly ids: readonly string[];
  readonly certainty: "clear" | "probable";
}

export interface TableLine {
  readonly part: TableCell | null;
  readonly description: TableCell | null;
  readonly quantity: TableCell | null;
  readonly unitPrice: TableCell | null;
  readonly amount: TableCell | null;
}

/** The rows of a page that belong to the table, the heading included. */
export interface TableRange {
  readonly page: number;
  readonly from: number;
  readonly to: number;
}

export interface TableResult {
  readonly lines: readonly TableLine[];
  readonly ranges: readonly TableRange[];
  /** A currency code printed in a column heading, with the piece it is in. */
  readonly codes: readonly { readonly code: string; readonly id: string }[];
  /** More lines than the reader will give: it gives none. */
  readonly tooMany: boolean;
}

/** The most lines kept while reading: one past the limit is enough to know there are too many. */
const LINE_CAP = 41;
/** A number, with a unit word after it when there is one: "50", "1,200", "12 PCS". */
const NUMBER_CELL = /^\d[\d.,\s]*(?:[a-z]{1,6}\.?)?$/i;

interface Column {
  kind: ColumnKind;
  loose: boolean;
  /** The heading words that made it, in lower case: "item". */
  readonly phrase: string;
  /** Left edge in percent: the heading's, then the mean of the rows that fit. */
  x: number;
  seen: number;
}

interface Heading {
  readonly columns: Column[];
  readonly codes: { code: string; id: string }[];
}

interface Assigned {
  readonly cells: readonly (RulePiece | null)[];
  /** One piece for each column, in order. */
  readonly full: boolean;
}

const phraseAt = (
  headings: readonly HeadingWord[],
  words: readonly string[],
  at: number,
) => headings.find((h) => h.words.every((w, k) => words[at + k] === w));

/**
 * Columns of a heading piece. A piece may hold two headings ("No. PART
 * NUMBER"), and the longest known phrase is taken first, so "unit price" is
 * never "unit" and "price". Words it does not know make one column of their
 * own, which is read and dropped.
 */
function columnsOf(
  headings: readonly HeadingWord[],
  piece: RulePiece,
  nextX: number,
  codes: { code: string; id: string }[],
): Column[] {
  let words = wordsOf(piece.text).map((w) => w.w);
  const last = words[words.length - 1];
  if (last !== undefined && words.length > 1 && CURRENCY_CODES.includes(last)) {
    codes.push({ code: last.toUpperCase(), id: piece.id });
    words = words.slice(0, -1);
    if (words[words.length - 1] === "in") words = words.slice(0, -1);
  }
  const found: { kind: ColumnKind; loose: boolean; phrase: string }[] = [];
  let unknown = 0;
  const flush = (): void => {
    if (unknown > 0) found.push({ kind: "other", loose: false, phrase: "" });
    unknown = 0;
  };
  for (let at = 0; at < words.length;) {
    const phrase = phraseAt(headings, words, at);
    if (phrase === undefined) {
      unknown += 1;
      at += 1;
    } else {
      flush();
      found.push({
        kind: phrase.kind,
        loose: phrase.loose,
        phrase: phrase.words.join(" "),
      });
      at += phrase.words.length;
    }
  }
  flush();
  // Where a piece holds several columns they share its width, so the ones
  // after the first are placed between this piece and the next.
  const span = Math.max(nextX - piece.x, found.length);
  return found.map((one, k) => ({
    ...one,
    x: piece.x + (span * k) / found.length,
    seen: k === 0 ? 1 : 0,
  }));
}

/**
 * "Item" is a word of a line-number column, and it is the description's too.
 * When another column already holds the line number and no column is headed
 * as a description, "Item" is the description, read as probable. Only the
 * types whose vocabulary asks for it do this: a PO's columns stay as they were.
 */
function itemAsDescription(columns: Column[]): void {
  const counters = columns.filter((c) => c.kind === "counter");
  const item = counters.find((c) => c.phrase === "item");
  if (
    item === undefined ||
    counters.length < 2 ||
    columns.some((c) => c.kind === "description")
  ) {
    return;
  }
  item.kind = "description";
  item.loose = true;
}

interface Placing {
  readonly cost: number;
  readonly columns: readonly number[];
}

/** Each piece takes the nearest column, in order, one piece to a column. */
function nearestInOrder(
  pieces: readonly RulePiece[],
  columns: readonly Column[],
): number[] | null {
  const memo = new Map<number, Placing | null>();
  const walk = (i: number, first: number): Placing | null => {
    if (i === pieces.length) return { cost: 0, columns: [] };
    const key = i * 1_000 + first;
    if (memo.has(key)) return memo.get(key) ?? null;
    const piece = pieces[i];
    let best: Placing | null = null;
    for (
      let j = first;
      piece !== undefined && j <= columns.length - (pieces.length - i);
      j++
    ) {
      const rest = walk(i + 1, j + 1);
      if (rest === null) continue;
      const cost = Math.abs(piece.x - (columns[j]?.x ?? 0)) + rest.cost;
      if (best === null || cost < best.cost) {
        best = { cost, columns: [j, ...rest.columns] };
      }
    }
    memo.set(key, best);
    return best;
  };
  if (pieces.length === 0 || pieces.length > columns.length) return null;
  const placed = walk(0, 0);
  return placed === null ? null : [...placed.columns];
}

export class PoRuleTable {
  constructor(
    private readonly board: RuleBoard,
    private readonly labels: LabelMatcher,
    private readonly vocabulary: RuleVocabulary = PO_VOCABULARY,
  ) {}

  find(): TableResult {
    const lines: TableLine[] = [];
    const ranges: TableRange[] = [];
    const codes: { code: string; id: string }[] = [];
    for (const page of this.board.pageNumbers()) {
      const started = ranges.length > 0;
      const pass = this.readPage(page, lines);
      if (pass === null) {
        // A page with no heading row goes on with the table of the page before only when it has one of its own.
        if (started) break;
        continue;
      }
      ranges.push(pass.range);
      codes.push(...pass.codes);
      if (pass.ended) break;
    }
    return {
      lines: lines.length > this.vocabulary.maxLines ? [] : lines,
      ranges,
      codes,
      tooMany: lines.length > this.vocabulary.maxLines,
    };
  }

  private readPage(
    page: number,
    lines: TableLine[],
  ): {
    range: TableRange;
    codes: { code: string; id: string }[];
    ended: boolean;
  } | null {
    let heading: Heading | null = null;
    let from = -1;
    let to = -1;
    let lastRow = -1;
    let ended = false;
    for (const row of this.board.rowsOf(page)) {
      const pieces = this.board.piecesIn(page, row);
      if (heading === null) {
        heading = this.headingOf(pieces);
        if (heading !== null) {
          from = row;
          to = row;
        }
        continue;
      }
      const line = this.rowOf(pieces, heading, row - lastRow <= 1, lines);
      if (line === "end" || lines.length >= LINE_CAP) {
        ended = true;
        break;
      }
      to = row;
      lastRow = row;
    }
    if (heading === null) return null;
    return { range: { page, from, to }, codes: heading.codes, ended };
  }

  /** The columns of a row that has three words of the table's own, or null when it is not a heading. */
  private headingOf(pieces: readonly RulePiece[]): Heading | null {
    const codes: { code: string; id: string }[] = [];
    const columns = pieces.flatMap((piece, at) =>
      columnsOf(
        this.vocabulary.headingWords,
        piece,
        pieces[at + 1]?.x ?? piece.x + 20,
        codes,
      ),
    );
    if (this.vocabulary.itemIsDescription) itemAsDescription(columns);
    const own = columns.filter((c) =>
      this.vocabulary.tableOwnKinds.includes(c.kind),
    );
    return own.length >= 3 ? { columns, codes } : null;
  }

  private assign(
    pieces: readonly RulePiece[],
    columns: readonly Column[],
  ): Assigned | null {
    if (pieces.length > columns.length) return null;
    const place =
      pieces.length === columns.length
        ? pieces.map((_, at) => at)
        : nearestInOrder(pieces, columns);
    if (place === null) return null;
    const cells: (RulePiece | null)[] = columns.map(() => null);
    place.forEach((column, at) => {
      cells[column] = pieces[at] ?? null;
    });
    return { cells, full: pieces.length === columns.length };
  }

  /**
   * A long description runs into the unit column in the text layer ("Terminal
   * PCS"). It is cut only when the table has a unit column, nothing stands in
   * it, and the last word is a unit of measure.
   */
  private withoutUnit(
    text: string,
    assigned: Assigned,
    columns: readonly Column[],
  ): string {
    const unitAt = columns.findIndex((c) => c.kind === "unit");
    if (unitAt < 0 || assigned.cells[unitAt] !== null) return text;
    const cut = /^(.+\S)\s+(\p{L}+)$/su.exec(text);
    const unit = cut?.[2];
    return cut !== null &&
      unit !== undefined &&
      UNIT_WORDS.includes(unit.toLowerCase())
      ? (cut[1] ?? text)
      : text;
  }

  /** A row with a total's label ends the table, whatever its other pieces are. */
  private isTotalRow(pieces: readonly RulePiece[]): boolean {
    return pieces.some((piece) => {
      const label = this.labels.of(piece);
      if (label === null) return false;
      if (label.caption) {
        return this.vocabulary.tableEndCaptions.includes(label.phrase);
      }
      const target = label.target;
      if (target === null) return false;
      if (!this.vocabulary.tableEndTargets.includes(target)) return false;
      if (label.rest === "") return true;
      const money = readMoney(label.rest);
      return money.ok || money.problem === "number_ambiguous";
    });
  }

  /** Adds a line, adds to the last line's description, or says the table has ended. */
  private rowOf(
    pieces: readonly RulePiece[],
    heading: Heading,
    directlyUnder: boolean,
    lines: TableLine[],
  ): "line" | "continues" | "end" {
    const { columns } = heading;
    if (this.isTotalRow(pieces)) return "end";
    const assigned = this.assign(pieces, columns);
    if (assigned === null) return "end";
    const at = (kind: ColumnKind): number =>
      columns.findIndex((c) => c.kind === kind);
    const cellOf = (kind: ColumnKind): TableCell | null => {
      const index = at(kind);
      const piece = assigned.cells[index] ?? null;
      const column = columns[index];
      if (piece === null || column === undefined) return null;
      const text =
        kind === "description"
          ? this.withoutUnit(piece.text, assigned, columns)
          : piece.text;
      return {
        text,
        ids: [piece.id],
        certainty: assigned.full && !column.loose ? "clear" : "probable",
      };
    };
    const quantity = assigned.cells[at("quantity")] ?? null;
    if (quantity !== null && NUMBER_CELL.test(quantity.text)) {
      if (assigned.full) {
        assigned.cells.forEach((piece, index) => {
          const column = columns[index];
          if (piece === null || column === undefined) return;
          column.x = (column.x * column.seen + piece.x) / (column.seen + 1);
          column.seen += 1;
        });
      }
      // A cell the type does not read stays empty, so a column beside Qty is never taken for it.
      const read = (kind: LineCell): TableCell | null =>
        this.vocabulary.lineCells.includes(kind) ? cellOf(kind) : null;
      lines.push({
        part: read("part"),
        description: read("description"),
        quantity: read("quantity"),
        unitPrice: read("unitPrice"),
        amount: read("amount"),
      });
      return "line";
    }
    const descriptionAt = at("description");
    const [only] = pieces;
    const last = lines[lines.length - 1];
    if (
      pieces.length === 1 &&
      only !== undefined &&
      last?.description !== undefined &&
      last.description !== null &&
      directlyUnder &&
      assigned.cells[descriptionAt] === only
    ) {
      lines[lines.length - 1] = {
        ...last,
        description: {
          ...last.description,
          text: `${last.description.text}\n${only.text}`,
          ids: [...last.description.ids, only.id],
        },
      };
      return "continues";
    }
    return "end";
  }
}
