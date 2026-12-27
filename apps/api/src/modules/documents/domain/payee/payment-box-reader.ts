import { BANK_DETAIL_KEYS, type BankDetailKey } from "@orderpilot/shared";
import { PoPromptParser } from "../extraction/po-prompt-parser.js";
import { PoPromptRenderer } from "../extraction/po-prompt.js";
import { RuleBoard } from "../extraction/po-rule-pieces.js";
import type { ReadPage } from "../extraction/segment-index.js";
import { LINE_BREAK } from "./printed-groups.js";
import { PaymentBox } from "./payment-box.js";
import { PaymentBoxScan } from "./payment-box-scan.js";

const LINE_BREAKS = /[\r\n\v\f\u0085\u2028\u2029]+/;

/** The wide letters, digits and signs of Chinese and Japanese type. */
const WIDE = /[\uFF01-\uFF5E]/g;
const WIDER_BY = 0xfee0;

/** A cell of several lines in one, with a sign between them that the rules know, and in plain letters and digits. */
const inOneLine = (text: string): string =>
  text
    .replace(WIDE, (sign) => String.fromCharCode(sign.charCodeAt(0) - WIDER_BY))
    .split(LINE_BREAKS)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(LINE_BREAK);

/**
 * Finds the payment box of a paper by rule: who is to be paid, and the account
 * number, the SWIFT code and the IBAN (#633, ADR 0113). No model is asked. It
 * sees what a person can see: a hidden piece is skipped, and a line that a model
 * read from a picture never counts as read. Two different values are never
 * chosen between, and what the rules cannot judge is left to a person.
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
    const scan = new PaymentBoxScan(
      new RuleBoard(shown.ok ? this.parser.parse(shown.text) : []),
      pages.flatMap((page) => page.segments),
    );
    const values = new Map<BankDetailKey, string>();
    const details = BANK_DETAIL_KEYS.map((key) => scan.detail(key, values));
    return new PaymentBox(scan.parties(), details, values);
  }
}
