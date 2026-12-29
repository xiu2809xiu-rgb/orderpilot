import { describe, expect, it } from "vitest";
import { HELP_TERMS, helpTermsIn } from "./help-terms.js";

const idsIn = (question: string): readonly string[] =>
  helpTermsIn(question).map(({ id }) => id);

describe("helpTermsIn", () => {
  it("finds every word of the glossary, by its short and by its long name", () => {
    for (const { id, term, long } of HELP_TERMS) {
      expect(idsIn(`What does ${term} mean?`), term).toEqual([id]);
      if (long !== undefined) {
        expect(idsIn(`what is a ${long}`), long).toEqual([id]);
      }
    }
  });

  it("reads the question as people type it", () => {
    for (const question of [
      "whats SPR",
      "what's an SPR?",
      "SPR meaning",
      "hi, what does spr stand for",
      "define SPR please",
    ]) {
      expect(idsIn(question), question).toEqual(["spr"]);
    }
    expect(idsIn("What do AWB and BL mean?")).toEqual(["awb", "bl"]);
    expect(idsIn("What is the difference between a PO and a PI?")).toEqual([
      "po",
      "pi",
    ]);
  });

  it("finds none in a question that does not ask what a word means", () => {
    for (const question of [
      "How do I send a PI?",
      "Where is the packing list of my order?",
      "Is Business Central down?",
      "",
    ]) {
      expect(idsIn(question), question).toEqual([]);
    }
  });

  it("finds none for a word that the glossary has not", () => {
    expect(idsIn("What does incoterm mean?")).toEqual([]);
    expect(idsIn("What is a pallet?")).toEqual([]);
  });
});
