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
import {
  LINE_BREAK,
  beforeDetails,
  detailsAtStart,
  detailsIn,
  isRestOfNumber,
} from "./bank-detail-text.js";
import { PaymentBoxLabels, type LabelHit } from "./payment-box-labels.js";
import {
  PaymentBoxPlaces,
  SAME_BLOCK,
  SAME_COLUMN,
} from "./payment-box-places.js";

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

const NAME_MAX = 120;
const FEWEST_LETTERS = 3;

const BEFORE_NAME = /^[\s:：;；,，.|\-\p{Pd}]+/u;
const ENDS_NAME = /[\s:：;；,，/|#\-\p{Pd}]/u;
/** A capital, a digit, or a letter of a script that has no capitals. */
const STARTS_NAME = /^[\p{Lu}\p{Lt}\p{Lo}\p{N}]/u;
const LINE_BREAKS = /[\r\n\v\f\u0085\u2028\u2029]+/;

/** A cell of several lines in one, with a sign between them that the rules know. */
const inOneLine = (text: string): string =>
  text
    .split(LINE_BREAKS)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(LINE_BREAK);

/**
 * A name after its label: one line, without the punctuation around it, and
 * never a number of a bank detail. "(Reg. No. 200012345A)" goes with its bracket.
 */
function nameIn(text: string): string | null {
  const [line = ""] = text
    .slice(0, NAME_MAX * 2)
    .replace(BEFORE_NAME, "")
    .split(LINE_BREAK);
  let name = beforeDetails(line).slice(0, NAME_MAX);
  const bracket = name.lastIndexOf("(");
  if (bracket > name.lastIndexOf(")")) name = name.slice(0, bracket);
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
 * Stricter than `namesSpectra`, because our own payee is what spares a person
 * the question: "Demo Vendor Ltd, for Spectra's PO 7" pays a vendor.
 */
const isSpectra = (name: string): boolean => wordsOf(name)[0]?.w === "spectra";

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
    const shown = this.renderer.render(
      pages.map((page) => ({
        ...page,
        segments: page.segments.map((segment) => ({
          ...segment,
          text: inOneLine(segment.text),
        })),
      })),
    );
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
  private readonly places: PaymentBoxPlaces;
  private readonly found: FoundDetail[] = [];
  private readonly payees: FoundText[] = [];
  private readonly madeOutTo: FoundText[] = [];
  /** Where the block of another bank began, while the labels being read are still in it. */
  private otherBank: RulePiece | null = null;

  constructor(board: RuleBoard, segments: readonly Segment[]) {
    this.segments = new Map(segments.map((one) => [one.id, one]));
    this.places = new PaymentBoxPlaces(
      board,
      this.labels,
      (piece) => this.segments.get(piece.id)?.box ?? null,
    );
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
        payee !== undefined && this.payees.every(({ text }) => isSpectra(text)),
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
    this.watchOtherBank(piece, hit);
    const { target } = hit.label;
    if (target === null || target === "otherBank") return;
    if (target === "payee") this.payees.push(...this.namesAfter(piece, hit));
    else if (target === "madeOutTo") {
      this.madeOutTo.push(...this.namesAfter(piece, hit));
    } else if (!this.isOtherBanks(piece)) {
      this.found.push(...this.detailsAfter(piece, hit, target));
    }
  }

  /** The details under "Intermediary bank" are that bank's, until the paper comes back to the payee. */
  private watchOtherBank(piece: RulePiece, hit: LabelHit): void {
    if (!hit.colon && !hit.opens) return;
    const { target, words } = hit.label;
    if (target === "otherBank") this.otherBank = piece;
    else if (target === "payee" || words[0] === "beneficiary") {
      this.otherBank = null;
    }
  }

  private isOtherBanks(piece: RulePiece): boolean {
    return (
      this.otherBank !== null &&
      this.otherBank.page === piece.page &&
      piece.x >= this.otherBank.x - SAME_COLUMN
    );
  }

  /** The value after a label, in its own piece or beside it, and what stands right under that value. */
  private detailsAfter(
    piece: RulePiece,
    hit: LabelHit,
    key: BankDetailKey,
  ): FoundDetail[] {
    const asked = hit.colon || hit.opens || hit.label.words.length > 1;
    const zone = this.labels.zone(piece, hit.to);
    const read = (text: string, at: RulePiece): FoundDetail[] =>
      detailsIn(key, text, asked).map((one) => ({
        key: one.key,
        text: one.value,
        piece: at,
      }));
    const here = read(zone.text, piece);
    if (!zone.open) return here;
    const places = here.length > 0 ? [] : this.places.beside(piece);
    const all = [
      here,
      ...places.map((other) => read(this.labels.zone(other, 0).text, other)),
    ].find((some) => some.length > 0);
    return all === undefined ? [] : [...all, ...this.under(piece, all)];
  }

  /** What the line under a value adds: a second one, or a longer reading of the first, so that a person types it. */
  private under(
    label: RulePiece,
    value: readonly FoundDetail[],
  ): FoundDetail[] {
    const last = value[value.length - 1];
    if (last === undefined) return [];
    const line = this.places.under(label, last.piece);
    if (line === null) return [];
    const next = detailsAtStart(last.key, line);
    if (next.length === 0 && isRestOfNumber(line)) {
      return [{ ...last, text: `${last.text} ${line}` }];
    }
    return next.map((one) => ({ ...last, key: one.key, text: one.value }));
  }

  /**
   * The name after a label. The words of a label stand in sentences too ("The
   * beneficiary bears no charges"), so without a colon one counts only at the
   * start of its piece, before a capital. One across the page counts only when
   * nothing nearer names anybody: a sheet of two columns has its values there,
   * and a printed page has another block.
   */
  private namesAfter(piece: RulePiece, hit: LabelHit): FoundText[] {
    if (!hit.colon && !hit.opens) return [];
    const zone = this.nameZone(piece, hit.to);
    const here = nameIn(zone.text);
    if (here !== null) {
      return hit.colon || STARTS_NAME.test(here) ? [{ text: here, piece }] : [];
    }
    if (!zone.open) return [];
    const beside = this.places.beside(piece);
    const isAcross = (other: RulePiece): boolean =>
      other.row === piece.row && other.x - piece.x > SAME_BLOCK;
    for (const other of [
      ...beside.filter((one) => !isAcross(one)),
      ...beside.filter(isAcross),
    ]) {
      const name = nameIn(this.nameZone(other, 0).text);
      if (name !== null) return [{ text: name, piece: other }];
    }
    return [];
  }

  /**
   * A name can hold words that are labels elsewhere ("Demo Bank Supplies",
   * "Swift Components"), so only these end one: a label with a colon, a label of
   * several words that names something, and a bank detail's before its value.
   */
  private nameZone(piece: RulePiece, from: number) {
    return this.labels.zone(piece, from, ({ label, colon, to }) => {
      const { target, words } = label;
      if (colon) return true;
      if (target === null) return false;
      if (words.length > 1) return true;
      const names = BANK_DETAIL_KEYS.find((key) => key === target);
      return (
        names !== undefined && detailsIn(names, piece.text.slice(to)).length > 0
      );
    });
  }
}
