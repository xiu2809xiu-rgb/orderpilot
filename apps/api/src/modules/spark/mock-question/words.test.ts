import { describe, expect, it } from "vitest";
import { sentencesOf, wordsOf } from "./words.js";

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
      "Find PO No. 4500123 rev. B from Quillon Pte. Ltd. please",
      "the P.O. of the B.L. for scan_0032.pdf",
      "the invoices of Dec. 2026",
    ]) {
      expect(sentencesOf(whole)).toEqual([whole]);
    }
  });

  it("ends at the dot of a day only where the next one begins", () => {
    expect(sentencesOf("the 5.12. invoices")).toEqual(["the 5.12 invoices"]);
    expect(sentencesOf("The PO of 5.12. Show me the invoice.")).toEqual([
      "The PO of 5.12.",
      "Show me the invoice.",
    ]);
  });

  it("says a month and a year without the word for it", () => {
    expect(sentencesOf("from the month of December in the year 2026")).toEqual([
      "from December in 2026",
    ]);
    expect(sentencesOf("the year of the PO, and this month")).toEqual([
      "the year of the PO, and this month",
    ]);
  });

  it("goes on with what was said when the next one only takes something away", () => {
    expect(sentencesOf("Show me the POs. Only those from Quillon.")).toEqual([
      "Show me the POs, Only those from Quillon.",
    ]);
    expect(
      sentencesOf("My documents. But not the invoices. Who sent them?"),
    ).toEqual(["My documents, But not the invoices.", "Who sent them?"]);
  });

  it("is none that only leads to another, thanks somebody, or says who wrote it", () => {
    expect(
      sentencesOf("Quick question. Where is PO 4500123? Thanks, Priya Nair"),
    ).toEqual(["Where is PO 4500123?"]);
    expect(sentencesOf("No. Show me PO 4500123. Thanks!")).toEqual([
      "Show me PO 4500123.",
    ]);
    // These are numbers.
    expect(sentencesOf("No. 4500123")).toEqual(["No. 4500123"]);
    expect(sentencesOf("2 invoices from Quillon")).toEqual([
      "2 invoices from Quillon",
    ]);
  });

  it("goes on with it as well when the next one says which ones are meant", () => {
    expect(sentencesOf("Show me the POs. I want the overdue ones.")).toEqual([
      "Show me the POs, the overdue ones.",
    ]);
    expect(sentencesOf("Show me the POs. Those from Quillon.")).toEqual([
      "Show me the POs, Those from Quillon.",
    ]);
    for (const two of [
      ["Find PO 4501.", "Is it the right one?"],
      ["Find PO 4501.", "I need it."],
      ["Find the POs.", "Those are urgent."],
    ]) {
      expect(sentencesOf(two.join(" "))).toEqual(two);
    }
  });

  it("leaves out what greets, what a mail puts before it, and what adds nothing", () => {
    for (const [question, sentence] of [
      ["Good morning team, show me the POs", "show me the POs"],
      ["Dear all, kindly share PO 4501", "kindly share PO 4501"],
      ["RE: FW: PO 4501", "PO 4501"],
      ["Same question for PO 4501", "for PO 4501"],
      ["Please share the same for PO 4501", "Please share for PO 4501"],
      ["Please do the needful: show me PO 4501", "show me PO 4501"],
      ["Requesting the PO 4501", "need the PO 4501"],
      ["got PO from Quillon or not ah?", "got PO from Quillon or not?"],
      ["got PO from Quillon anot", "got PO from Quillon or not"],
    ] as const) {
      expect(sentencesOf(question)).toEqual([sentence]);
    }
    // These are a name, a paper and a question about the work.
    for (const whole of [
      "the invoice from Tan Ah Kow",
      "the same invoice for PO 4501",
      "Which papers are required for PO 4501?",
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

  it("compares a word as it is meant, and keeps it as it was typed", () => {
    expect(wordsOf("cant invocies")).toMatchObject([
      { typed: "cant", low: "can't" },
      { typed: "invocies", low: "invoices" },
    ]);
  });

  it("reads no word in the sign of 'PO = 4500123', and two in 'PO-number'", () => {
    expect(lowOf("PO = 4500123")).toEqual(["po", "4500123"]);
    expect(lowOf("PO-number 4500123")).toEqual(["po", "number", "4500123"]);
  });

  it("parts a kind from the number behind its sign, and the two words of 'packing-list'", () => {
    expect(lowOf("Invoice#88020 and packing-lists, purchase-order")).toEqual([
      "invoice",
      "88020",
      "and",
      "packing",
      "lists",
      "purchase",
      "order",
    ]);
    // A PO number is written like this in one word.
    expect(lowOf("PO#4500123 P.O.#4500123")).toEqual([
      "po#4500123",
      "p.o.#4500123",
    ]);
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

  it("knows that a comma ends a phrase, and that neither the dot of 'Pte.' nor the brackets of '(Pvt)' do", () => {
    const endsIn = (sentence: string) =>
      wordsOf(sentence).flatMap(({ typed, ends }) => (ends ? [typed] : []));
    expect(endsIn("Quillon Pte. Ltd., the last one")).toEqual(["Ltd"]);
    expect(endsIn("Selvaran (Pvt) Ltd (the late one) and (Pvt), too")).toEqual([
      "one",
      "Pvt",
    ]);
    // Some people leave a blank before it.
    expect(endsIn("Quillon , I lost it ?")).toEqual(["Quillon", "it"]);
  });

  it("reads each dash that stands alone as one word, which ends nothing", () => {
    expect(wordsOf("PO-4500123 \u2014 December")[1]).toEqual({
      typed: "\u2014",
      low: "-",
      owner: null,
      ends: false,
      capital: false,
    });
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

  it("sees a capital in any alphabet, and none in a sentence that has no small letter", () => {
    const capitalsIn = (sentence: string) =>
      wordsOf(sentence).flatMap(({ typed, capital }) =>
        capital ? [typed] : [],
      );
    expect(capitalsIn("\u00d6strel quillon 4500123")).toEqual(["\u00d6strel"]);
    expect(capitalsIn("FIND THE QUILLON INVOICES")).toEqual([]);
    // Two words say too little to tell.
    expect(capitalsIn("QUILLON INVOICES")).toEqual(["QUILLON", "INVOICES"]);
  });
});
