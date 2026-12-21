import { describe, expect, it } from "vitest";
import { makeCsv, makePng } from "../../../../test/support/synthetic-files.js";
import { CsvSniffer } from "./csv-sniffer.js";

const sniffer = new CsvSniffer();
const text = (value: string) => Buffer.from(value, "utf8");

describe("CsvSniffer", () => {
  it("passes plain CSV, with a byte order mark, with quotes, commas and line breaks inside cells", () => {
    const rows = [
      ["Part", "Description", "Qty"],
      ["SYN-1", 'A "quoted", comma', "4"],
      ["SYN-2", "two\nlines", "-12.50"],
    ];
    expect(sniffer.sniff(makeCsv(rows))).toEqual({ ok: true });
    expect(sniffer.sniff(makeCsv(rows, { bom: true }))).toEqual({ ok: true });
    expect(sniffer.sniff(makeCsv(rows, { eol: "\n" }))).toEqual({ ok: true });
  });

  it("calls no bytes at all empty", () => {
    expect(sniffer.sniff(Buffer.alloc(0))).toEqual({
      ok: false,
      code: "empty",
    });
  });

  it("refuses a NUL byte, other control bytes, text that is not UTF-8, and a picture", () => {
    for (const body of [
      Buffer.concat([text("a,b\n1,"), Buffer.from([0]), text("2\n")]),
      text("a,b\u0007\n1,2\n"),
      Buffer.from([0x61, 0x2c, 0xff, 0xfe, 0x0a]),
      makePng(),
    ]) {
      expect(sniffer.sniff(body)).toEqual({ ok: false, code: "not_csv" });
    }
  });

  it("refuses a cell that starts like a formula, with spaces or quotes before it", () => {
    for (const cell of [
      "=SUM(A1:A2)",
      "+cmd|' /C calc'!A0",
      "-2+3",
      "@SUM(1)",
      "  =1+1",
      '"=1+1"',
      "'=1+1",
      "\t=1+1",
    ]) {
      const body = makeCsv([
        ["Part", "Note"],
        ["SYN-1", cell],
      ]);
      expect(sniffer.sniff(body), cell).toEqual({
        ok: false,
        code: "formula_in_csv",
      });
    }
  });

  it("lets a plain number through, with a sign, a decimal point or thousands", () => {
    for (const cell of [
      "-12.50",
      "+7",
      "-0.5",
      "1e3",
      "-1e-3",
      "-1,234.50",
      "12",
    ]) {
      expect(sniffer.sniff(makeCsv([["Amount"], [cell]])), cell).toEqual({
        ok: true,
      });
    }
    // The word after the sign makes it a formula again.
    expect(sniffer.sniff(makeCsv([["Amount"], ["-12.50x"]]))).toEqual({
      ok: false,
      code: "formula_in_csv",
    });
  });

  it("refuses a quote that is never closed, too many lines, too many columns and a line that is too long", () => {
    expect(sniffer.sniff(text('a,b\n"open,1\n'))).toEqual({
      ok: false,
      code: "not_csv",
    });
    const small = new CsvSniffer({
      maxRows: 3,
      maxColumns: 3,
      maxRowChars: 40,
    });
    expect(small.sniff(text("a\nb\nc\n"))).toEqual({ ok: true });
    expect(small.sniff(text("a\nb\nc\nd\n"))).toEqual({
      ok: false,
      code: "not_csv",
    });
    expect(small.sniff(text("a,b,c,d\n"))).toEqual({
      ok: false,
      code: "not_csv",
    });
    expect(small.sniff(text(`${"x".repeat(41)}\n`))).toEqual({
      ok: false,
      code: "not_csv",
    });
  });
});
