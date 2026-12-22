import { describe, expect, it } from "vitest";
import { CorrectionValue } from "./correction-value.js";

const values = new CorrectionValue();

describe("CorrectionValue: the shape of what was typed", () => {
  it("refuses a blank value, and one of white space only", () => {
    for (const typed of ["", "   ", "\t "]) {
      expect(
        values.check("customerName", typed),
        JSON.stringify(typed),
      ).toEqual({
        ok: false,
        code: "blank",
      });
    }
  });

  it("refuses a value past the length of its kind, counted in characters and not in code units", () => {
    expect(values.check("customerName", "a".repeat(300)).ok).toBe(true);
    expect(values.check("customerName", "a".repeat(301))).toEqual({
      ok: false,
      code: "too_long",
    });
    // 301 emoji are 602 UTF-16 units and 301 characters: still one over.
    expect(values.check("customerName", "\u{1F600}".repeat(301))).toEqual({
      ok: false,
      code: "too_long",
    });
    expect(values.check("poDate", "2".repeat(41))).toEqual({
      ok: false,
      code: "too_long",
    });
  });

  it("refuses a line break in a kind of one line, whichever break it is", () => {
    for (const brk of [
      "\n",
      "\r",
      "\r\n",
      "\u0085",
      "\u2028",
      "\u2029",
      "\u000B",
      "\u000C",
    ]) {
      expect(
        values.check("poNumber", `PO${brk}1`),
        JSON.stringify(brk),
      ).toEqual({
        ok: false,
        code: "line_break",
      });
    }
  });

  it("lets an address run over several lines, and refuses the breaks that are not a line end", () => {
    expect(values.check("shipTo", "1 Road\nSingapore 119")).toEqual({
      ok: true,
      value: "1 Road, Singapore 119",
    });
    expect(values.check("shipTo", "1 Road\r\nSingapore 119").ok).toBe(true);
    expect(values.check("shipTo", "1 Road\u2028Singapore")).toEqual({
      ok: false,
      code: "line_break",
    });
  });

  it("refuses a character nobody can see: zero width, bidirectional, tag, a control and the blank Braille", () => {
    for (const unseen of [
      "\u200B",
      "\u200D",
      "\u202E",
      "\u2066",
      "\uFEFF",
      "\u{E0041}",
      "\u0007",
      "\u2800",
      "\uFE0F",
    ]) {
      expect(
        values.check("customerName", `Acme${unseen}Ltd`),
        JSON.stringify(unseen),
      ).toEqual({ ok: false, code: "unseen_character" });
    }
    // Alone it is not blank: it is unseen, and says so.
    expect(values.check("customerName", "\u200B")).toEqual({
      ok: false,
      code: "unseen_character",
    });
  });

  it("takes a tab as white space and stores one space", () => {
    expect(values.check("customerName", "Acme\tLtd")).toEqual({
      ok: true,
      value: "Acme Ltd",
    });
  });
});

describe("CorrectionValue: reading what was typed like a printed value", () => {
  it("stores a date as a read one is, from any form that reads one way", () => {
    expect(values.check("poDate", "2026-03-05")).toEqual({
      ok: true,
      value: "2026-03-05",
    });
    expect(values.check("poDate", "5 Mar 2026")).toEqual({
      ok: true,
      value: "2026-03-05",
    });
    expect(values.check("poDate", "25/03/2026")).toEqual({
      ok: true,
      value: "2026-03-25",
    });
  });

  it("refuses 03/04/2026, which reads two ways, and asks for an unambiguous one", () => {
    expect(values.check("poDate", "03/04/2026")).toEqual({
      ok: false,
      code: "date_ambiguous",
    });
  });

  it("refuses a date that does not exist, and text that is not a date", () => {
    expect(values.check("poDate", "2026-02-30")).toEqual({
      ok: false,
      code: "bad_format",
    });
    expect(values.check("poDate", "next Tuesday")).toEqual({
      ok: false,
      code: "bad_format",
    });
  });

  it("stores an amount as a read one is, and refuses one that reads two ways", () => {
    expect(values.check("lines.unitPrice", "USD 1,234.5")).toEqual({
      ok: true,
      value: "1234.50",
    });
    expect(values.check("total", "1,234")).toEqual({
      ok: false,
      code: "number_ambiguous",
    });
    expect(values.check("total", "twelve")).toEqual({
      ok: false,
      code: "bad_format",
    });
  });

  it("stores a quantity as a whole number above zero", () => {
    expect(values.check("lines.quantity", "1,200 pcs")).toEqual({
      ok: true,
      value: "1200",
    });
    expect(values.check("lines.quantity", "0")).toEqual({
      ok: false,
      code: "bad_format",
    });
    expect(values.check("lines.quantity", "2.5")).toEqual({
      ok: false,
      code: "bad_format",
    });
  });

  it("refuses a bare $, which is many currencies, and asks for a three-letter code", () => {
    expect(values.check("currency", "$")).toEqual({
      ok: false,
      code: "currency_ambiguous",
    });
    expect(values.check("currency", "usd")).toEqual({ ok: true, value: "USD" });
    expect(values.check("currency", "US$")).toEqual({ ok: true, value: "USD" });
    expect(values.check("currency", "Dollars")).toEqual({
      ok: false,
      code: "bad_format",
    });
  });

  it("never carries a refused value in what it answers", () => {
    const secret = "S3CRET-VALUE-9931";
    for (const key of [
      "poDate",
      "total",
      "currency",
      "lines.quantity",
    ] as const) {
      expect(JSON.stringify(values.check(key, secret))).not.toContain(secret);
    }
  });
});

describe("CorrectionValue: a key of another set (A-2)", () => {
  it("judges each new key by its own kind", () => {
    expect(values.check("amountDue", "3,000.00")).toEqual({
      ok: true,
      value: "3000.00",
    });
    expect(values.check("amountDue", "three thousand").ok).toBe(false);
    expect(values.check("totalQuantity", "142")).toEqual({
      ok: true,
      value: "142",
    });
    expect(values.check("totalQuantity", "12.5").ok).toBe(false);
    expect(values.check("piDate", "2026-12-22")).toEqual({
      ok: true,
      value: "2026-12-22",
    });
    expect(values.check("piNumber", "PI-DEMO-0001").ok).toBe(true);
  });
});
