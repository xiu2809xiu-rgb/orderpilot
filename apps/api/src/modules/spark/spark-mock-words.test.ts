import { describe, expect, it } from "vitest";
import { isCapitalised, sentencesOf, wordsOf } from "./spark-mock-words.js";

const lowOf = (sentence: string) => wordsOf(sentence).map(({ low }) => low);

describe("the sentences of a question", () => {
  it("ends one at a question mark, an exclamation mark, a new line, and a dot after a whole word or a number", () => {
    expect(
      sentencesOf(
        "Hi Spark! It came in 2026. Is it here? I want it today. Show me\nthe invoice",
      ),
    ).toEqual([
      "Hi Spark!",
      "It came in 2026.",
      "Is it here?",
      "I want it today.",
      "Show me",
      "the invoice",
    ]);
  });

  it("does not end one at the dot of an abbreviation, of a number or of a file name", () => {
    for (const whole of [
      "Find PO No. 4500123 from Quillon Pte. Ltd. please",
      "the P.O. of the B.L. for scan_0032.pdf",
    ]) {
      expect(sentencesOf(whole)).toEqual([whole]);
    }
  });

  it("has none when nothing was asked", () => {
    expect(sentencesOf("")).toEqual([]);
    expect(sentencesOf("\n\n")).toEqual([]);
  });
});

describe("the words of a sentence", () => {
  it("leaves out the marks around a word, and keeps those inside it", () => {
    expect(
      wordsOf('Find ("HX-MK-750B") in scan_0032.pdf, please?').map(
        ({ typed }) => typed,
      ),
    ).toEqual(["Find", "HX-MK-750B", "in", "scan_0032.pdf", "please"]);
  });

  it("compares an abbreviation without its dots or slashes, in one spelling", () => {
    expect(lowOf("the P.O. and the B/L, or two B/Ls")).toEqual([
      "the",
      "po",
      "and",
      "the",
      "bl",
      "or",
      "two",
      "bls",
    ]);
    // Not an abbreviation: a part of the name, and a number.
    expect(lowOf("24/7 and/or a.b.c.d")).toEqual(["24/7", "and/or", "abcd"]);
  });

  it("tells an owner from a plural, with either apostrophe", () => {
    const [quillon, halvorn, lists, dont] = wordsOf(
      "Quillon's Halvorn\u2019s lists don\u2019t",
    );
    expect(quillon).toMatchObject({ low: "quillon", owner: "Quillon" });
    expect(halvorn).toMatchObject({ low: "halvorn", owner: "Halvorn" });
    expect(lists).toMatchObject({ low: "lists", owner: null });
    expect(dont).toMatchObject({ low: "don't", owner: null });
  });

  it("knows that a comma ends a phrase, and that the dot of 'Pte.' does not", () => {
    expect(
      wordsOf("Quillon Pte. Ltd., the (late) one").map(({ ends }) => ends),
    ).toEqual([false, false, true, false, true, false]);
  });

  it("reads each dash that stands alone as one word", () => {
    expect(lowOf("1 - 15 \u2013 20 \u2014 December")).toEqual([
      "1",
      "-",
      "15",
      "-",
      "20",
      "-",
      "december",
    ]);
  });

  it("has none for marks alone", () => {
    expect(wordsOf("  ... ?! ")).toEqual([]);
  });

  it("sees a capital in any alphabet", () => {
    const [ostrel, lower, digit] = wordsOf("\u00d6strel quillon 4500123");
    expect(
      [ostrel, lower, digit].map((word) => word && isCapitalised(word)),
    ).toEqual([true, false, false]);
  });
});
