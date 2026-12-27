import {
  BANK_DETAIL_KEYS,
  type BankDetailKey,
  type PayeeDetailFind,
} from "@orderpilot/shared";
import { normaliseBankField } from "../../../governance/domain/bank-details.js";
import { PoPromptParser } from "../extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "../extraction/po-prompt.js";
import {
  RuleBoard,
  wordsOf,
  type RulePiece,
} from "../extraction/po-rule-pieces.js";
import { namesSpectra } from "../extraction/rule-parties.js";
import type { ReadPage } from "../extraction/segment-index.js";
import type { Box, Segment } from "../text-layer.js";
import { detailsIn } from "./bank-detail-text.js";
import { PaymentBoxLabels, type LabelHit } from "./payment-box-labels.js";

/** Where a detail is printed and whether it can be taken as printed. The number itself is not here. */
export interface PrintedDetail {
  readonly key: BankDetailKey;
  readonly found: PayeeDetailFind;
  readonly page: number | null;
  readonly box: Box | null;
  readonly segmentIds: readonly string[];
}

/** Who a paper names: the payee, and the one it is made out to. */
export interface PrintedParties {
  /** The payee's name as printed, or null when none or two different ones are. */
  readonly payeeName: string | null;
  /** The money is asked for Spectra. */
  readonly payeeIsUs: boolean;
  /** Spectra is the one asked to pay. */
  readonly madeOutToUs: boolean;
  /** A model read the payee's name from a picture: good enough to suggest, never to spare a person the question. */
  readonly payeeFromPicture: boolean;
}

/**
 * What a page says about being paid. The numbers are private, so that printing
 * or serialising the object shows none, and `printedValue` is the only way to
 * one: to seal it, and for nothing else.
 */
export class PaymentBox {
  readonly #values: ReadonlyMap<BankDetailKey, string>;

  constructor(
    readonly parties: PrintedParties,
    readonly details: readonly PrintedDetail[],
    values: ReadonlyMap<BankDetailKey, string>,
  ) {
    this.#values = values;
  }

  /** The number as printed, only for a detail that was `read`. */
  printedValue(key: BankDetailKey): string | null {
    return this.#values.get(key) ?? null;
  }
}

interface FoundText {
  readonly text: string;
  readonly piece: RulePiece;
}
interface FoundDetail extends FoundText {
  readonly key: BankDetailKey;
}

/** One column of a printed box, in percent of the page, and how far down its value may stand. */
const SAME_COLUMN = 3;
const ROWS_BELOW = 2;
/** A name further to the right than this is most often in another block of the page. */
const SAME_BLOCK = 35;
const NAME_MAX = 120;
const FEWEST_LETTERS = 3;

const BEFORE_NAME = /^[\s:：;；,，.\-\p{Pd}]+/u;
const ENDS_NAME = /[\s:：;；,，\-\p{Pd}]/u;
const HAS_LETTER = /\p{L}/u;
/** A capital, a digit, or a letter of a script that has no capitals. */
const STARTS_NAME = /^[\p{Lu}\p{Lt}\p{Lo}\p{N}]/u;

/** A name after its label: from its first letter or digit, without the punctuation that ends it. */
function nameIn(text: string): string | null {
  let name = text.slice(0, NAME_MAX * 2).replace(BEFORE_NAME, "");
  name = name.slice(0, NAME_MAX);
  while (name !== "" && ENDS_NAME.test(name.slice(-1))) {
    name = name.slice(0, -1);
  }
  return (name.match(/\p{L}/gu)?.length ?? 0) >= FEWEST_LETTERS ? name : null;
}

const sameName = (name: string): string =>
  wordsOf(name)
    .map((word) => word.w)
    .join(" ");

/**
 * Finds the payment box of a paper by rule: who is to be paid, and the account
 * number, the SWIFT code and the IBAN (#633, ADR 0113). No model is asked. It
 * sees what a person can see: a hidden piece is skipped, and a line that a model
 * read from a picture never counts as read. Two different values are never
 * chosen between.
 */
export class PaymentBoxReader {
  private readonly renderer = new PoPromptRenderer({
    maxPages: Number.POSITIVE_INFINITY,
    maxCharacters: Number.POSITIVE_INFINITY,
  });
  private readonly parser = new PoPromptParser();

  read(pages: readonly ReadPage[]): PaymentBox {
    const shown = this.renderer.render(pages);
    const board = new RuleBoard(shown.ok ? this.parser.parse(shown.text) : []);
    const paper = new PaperScan(
      board,
      pages.flatMap((page) => page.segments),
    );
    const values = new Map<BankDetailKey, string>();
    const details = BANK_DETAIL_KEYS.map((key) => paper.detail(key, values));
    return new PaymentBox(paper.parties(), details, values);
  }
}

/** One document while it is read: its pieces, its labels and what stood after them. */
class PaperScan {
  private readonly labels = new PaymentBoxLabels();
  private readonly segments: ReadonlyMap<string, Segment>;
  private readonly found: FoundDetail[] = [];
  private readonly payees: FoundText[] = [];
  private readonly madeOutTo: FoundText[] = [];

  constructor(
    private readonly board: RuleBoard,
    segments: readonly Segment[],
  ) {
    this.segments = new Map(segments.map((one) => [one.id, one]));
    for (const piece of board.pieces) {
      for (const hit of this.labels.in(piece)) this.take(piece, hit);
    }
  }

  parties(): PrintedParties {
    const [payee] = this.payees;
    const names = new Set(this.payees.map(({ text }) => sameName(text)));
    return {
      payeeName: payee !== undefined && names.size === 1 ? payee.text : null,
      payeeIsUs:
        payee !== undefined &&
        this.payees.every(({ text }) => namesSpectra(text)),
      madeOutToUs: this.madeOutTo.some(({ text }) => namesSpectra(text)),
      payeeFromPicture: this.payees.some(({ piece }) =>
        this.isFromPicture(piece),
      ),
    };
  }

  detail(
    key: BankDetailKey,
    values: Map<BankDetailKey, string>,
  ): PrintedDetail {
    const found = this.found.filter((one) => one.key === key);
    const [first] = found;
    if (first === undefined) {
      return { key, found: "none", page: null, box: null, segmentIds: [] };
    }
    const different = new Set(
      found.map(({ text }) => normaliseBankField(key, text)),
    );
    const typed = found.find(({ piece }) => !this.isFromPicture(piece));
    const shown = typed ?? first;
    const state: PayeeDetailFind =
      different.size > 1 ? "several" : typed === undefined ? "picture" : "read";
    if (state === "read") values.set(key, shown.text);
    return {
      key,
      found: state,
      page: shown.piece.page,
      box: this.segments.get(shown.piece.id)?.box ?? null,
      segmentIds: [shown.piece.id],
    };
  }

  /** A piece without a segment is not known to be the page's own text, so it does not count as such. */
  private isFromPicture(piece: RulePiece): boolean {
    const segment = this.segments.get(piece.id);
    return (
      segment === undefined ||
      segment.flags.some(({ flag }) => flag === "model_read")
    );
  }

  private take(piece: RulePiece, hit: LabelHit): void {
    const { target } = hit.label;
    if (target === null) return;
    if (target === "payee") this.payees.push(...this.namesAfter(piece, hit));
    else if (target === "madeOutTo") {
      this.madeOutTo.push(...this.namesAfter(piece, hit));
    } else this.found.push(...this.detailsAfter(piece, hit, target));
  }

  /** Where a value stands when its label's own piece has none: to the right, then below. */
  private near(piece: RulePiece): RulePiece[] {
    const right = this.board.rightOf(piece);
    const below = this.board.below(piece, SAME_COLUMN, ROWS_BELOW)?.piece;
    return [right, below ?? null].filter(
      (one): one is RulePiece =>
        one !== null && this.labels.in(one)[0]?.from !== 0,
    );
  }

  private detailsAfter(
    piece: RulePiece,
    hit: LabelHit,
    key: BankDetailKey,
  ): FoundDetail[] {
    const read = (text: string, at: RulePiece): FoundDetail[] =>
      detailsIn(key, text).map((one) => ({
        key: one.key,
        text: one.value,
        piece: at,
      }));
    const zone = this.labels.zoneAfter(piece, hit, () => true);
    const here = read(zone.text, piece);
    if (here.length > 0 || !zone.open) return here;
    for (const other of this.near(piece)) {
      const [label] = this.labels.in(other);
      const there = read(other.text.slice(0, label?.from), other);
      if (there.length > 0) return there;
    }
    return [];
  }

  /**
   * The name after a label. The words of a label stand in sentences too ("The
   * beneficiary bears no charges"), so without a colon one counts only at the
   * start of its piece, before a capital. A name can hold words that are labels
   * elsewhere ("Demo Bank Supplies"), so only a label with a colon, or one of
   * several words that names something, ends it. One across the page counts only
   * when nothing nearer names anybody: a sheet of two columns has its values
   * there, and a printed page has another block.
   */
  private namesAfter(piece: RulePiece, hit: LabelHit): FoundText[] {
    if (!hit.colon && HAS_LETTER.test(piece.text.slice(0, hit.from))) return [];
    const zone = this.labels.zoneAfter(
      piece,
      hit,
      ({ colon, label }) =>
        colon || (label.target !== null && label.words.length > 1),
    );
    const here = nameIn(zone.text);
    if (here !== null) {
      return hit.colon || STARTS_NAME.test(here) ? [{ text: here, piece }] : [];
    }
    if (!zone.open) return [];
    const near = this.near(piece);
    const isAcross = (other: RulePiece): boolean =>
      other.row === piece.row && other.x - piece.x > SAME_BLOCK;
    for (const other of [
      ...near.filter((one) => !isAcross(one)),
      ...near.filter(isAcross),
    ]) {
      const name = nameIn(other.text);
      if (name !== null) return [{ text: name, piece: other }];
    }
    return [];
  }
}
