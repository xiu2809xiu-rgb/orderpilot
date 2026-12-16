import { parseCsv, type CsvLimits } from "../reader/csv-parse.mjs";
import type { SniffResult } from "./sniff-result.js";

export const CSV_CAPS: CsvLimits = {
  maxRows: 50_000,
  maxColumns: 200,
  maxRowChars: 32_768,
};

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
/** Control characters other than tab, line feed and carriage return: text has none. */
// eslint-disable-next-line no-control-regex -- the point is to find them
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** What a spreadsheet takes for the start of a formula, after anything that hides it. */
const FORMULA_START = /^[\s"']*[=+\-@]/;
/** A plain number: a sign, digits (with thousands groups), a decimal part and an exponent. */
const PLAIN_NUMBER = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$/;

/**
 * A CSV by its bytes: UTF-8 (a byte order mark allowed), no NUL and no other
 * control byte, parsed as RFC 4180 within a cap on lines, columns and a
 * line's length, and no cell that starts like a formula. A cell that starts
 * with = + - or @ runs as a formula when the file is later opened in Excel,
 * so it is refused, unless it is a plain number such as -12.50.
 */
export class CsvSniffer {
  constructor(private readonly caps: CsvLimits = CSV_CAPS) {}

  sniff(bytes: Buffer): SniffResult {
    if (bytes.length === 0) return { ok: false, code: "empty" };
    const body = bytes.subarray(0, 3).equals(BOM) ? bytes.subarray(3) : bytes;
    if (body.length === 0) return { ok: false, code: "empty" };
    if (body.includes(0)) return { ok: false, code: "not_csv" };
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(body);
    } catch {
      return { ok: false, code: "not_csv" };
    }
    if (CONTROL.test(text)) return { ok: false, code: "not_csv" };
    const parsed = parseCsv(text, this.caps);
    if (!("rows" in parsed)) return { ok: false, code: "not_csv" };
    for (const row of parsed.rows) {
      for (const cell of row) {
        if (FORMULA_START.test(cell) && !PLAIN_NUMBER.test(cell.trim())) {
          return { ok: false, code: "formula_in_csv" };
        }
      }
    }
    return { ok: true };
  }
}
