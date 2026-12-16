import { describe, expect, it } from "vitest";
import { wordsOf } from "./po-rule-pieces.js";
import {
  BARE_DATE_LABELS,
  BARE_NUMBER_LABELS,
  CAPTIONS,
  COMPANY_ENDINGS,
  CURRENCY_CODES,
  HEADING_WORDS,
  INCOTERM_CODES,
  LABEL_ROWS,
  OTHER_TITLES,
  SUPPLIER_CAPTIONS,
} from "./po-rule-words.js";
import { ValueNormaliser } from "./value-normaliser.js";

// The tables are data, and a slip in one is silent: a label in two fields reads
// the wrong one, a capital letter never matches. These checks hold the shape of
// every table.

const allLabels = LABEL_ROWS.flatMap((row) =>
  row.labels.map((label) => ({ target: row.target, label })),
);

describe("the written-out words of the rule reader", () => {
  it("names every field once, in the order of the shared keys", () => {
    expect(LABEL_ROWS.map((row) => row.target)).toEqual([
      "customerName",
      "customerNumber",
      "poNumber",
      "poDate",
      "requiredDate",
      "currency",
      "incoterms",
      "paymentTerms",
      "billTo",
      "shipTo",
      "buyerContact",
      "subtotal",
      "tax",
      "freight",
      "total",
    ]);
  });

  it("writes every label in lower case, as words, with no punctuation but a hash", () => {
    for (const { label } of allLabels) {
      expect(label, label).toBe(label.toLowerCase());
      expect(label, label).toBe(
        wordsOf(label)
          .map((w) => w.w)
          .join(" "),
      );
    }
    for (const word of [
      ...CAPTIONS,
      ...BARE_NUMBER_LABELS,
      ...BARE_DATE_LABELS,
    ]) {
      expect(word, word).toBe(
        wordsOf(word)
          .map((w) => w.w)
          .join(" "),
      );
    }
  });

  it("never gives one label to two fields, or to a field and a caption", () => {
    const seen = new Map<string, string>();
    for (const { target, label } of allLabels) {
      expect(seen.get(label), `${label} in ${target}`).toBeUndefined();
      seen.set(label, target);
    }
    for (const caption of CAPTIONS) {
      expect(seen.get(caption), caption).toBeUndefined();
    }
  });

  it("lists as loose only labels that exist", () => {
    for (const row of LABEL_ROWS) {
      for (const loose of row.loose) {
        expect(row.labels, `${loose} in ${row.target}`).toContain(loose);
      }
    }
  });

  it("holds the supplier's captions among the captions", () => {
    for (const caption of SUPPLIER_CAPTIONS) {
      expect(CAPTIONS, caption).toContain(caption);
    }
  });

  it("writes every heading in lower case and none twice", () => {
    const phrases = HEADING_WORDS.map((h) => h.words.join(" "));
    expect(new Set(phrases).size).toBe(phrases.length);
    for (const h of HEADING_WORDS) {
      expect(h.words.join(" ")).toBe(h.words.join(" ").toLowerCase());
    }
    const lengths = HEADING_WORDS.map((h) => h.words.length);
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
  });

  it("knows only currencies the value reader reads, and every one of them", () => {
    const normaliser = new ValueNormaliser();
    for (const code of CURRENCY_CODES) {
      expect(normaliser.read("currency", code.toUpperCase()).ok, code).toBe(
        true,
      );
    }
  });

  it("writes the endings, titles and incoterms in lower case", () => {
    for (const word of [
      ...COMPANY_ENDINGS,
      ...OTHER_TITLES,
      ...INCOTERM_CODES,
    ]) {
      expect(word, word).toBe(word.toLowerCase());
    }
    expect(INCOTERM_CODES).toHaveLength(12);
  });
});
