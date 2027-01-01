import { describe, expect, it } from "vitest";
import { ownWordsOf, withoutWords } from "./own-words.js";

describe("a text without the words of its order", () => {
  it("has each word starred out at the same length, wherever it stands on its own", () => {
    expect(
      withoutWords("PO-1 and PO-1: 6 docks, (PO-1).", ["PO-1", "6 docks"]),
    ).toBe("**** and ****: *******, (****).");
  });

  it.each([
    ["the start of a longer number", "we can supply 745"],
    ["the start of a number with thousands", "we can supply 74,000"],
    ["the start of a number with a fraction", "we can supply 74.5"],
    ["the end of a longer number", "we can supply 174"],
    ["the start of a word", "we can supply 74s"],
  ])("keeps a word that is only %s", (_, text) => {
    expect(withoutWords(text, ["74"])).toBe(text);
  });

  it("takes a number that a sentence ends with, or a comma follows", () => {
    expect(withoutWords("We have 74. Or 74, if you like.", ["74"])).toBe(
      "We have **. Or **, if you like.",
    );
  });

  it("finds the longer of two words that begin alike, in whatever order they come", () => {
    for (const words of [
      ["Dock", "Dock Pro 2"],
      ["Dock Pro 2", "Dock"],
    ]) {
      expect(withoutWords("Dock Pro 2 and Dock", words)).toBe(
        "********** and ****",
      );
    }
  });

  it("goes on behind a place where the word did not stand on its own", () => {
    expect(withoutWords("745 or 74", ["74"])).toBe("745 or **");
  });

  it("is the same text when there is nothing to take out", () => {
    expect(withoutWords("Hello", ["", "Bye"])).toBe("Hello");
  });
});

describe("the words of an order", () => {
  it("are its numbers and names as a message writes them, each on one line", () => {
    const reference = `PO-1\n${"9".repeat(80)}`;
    expect(
      ownWordsOf({
        orderNo: "SO-20261225-0001",
        customerNo: "C-0001",
        customerName: "Synthetic\u200b Trading",
        customerPoReference: reference,
        lines: [
          {
            itemNo: "I-0001",
            description: "27 inch\r\n monitor",
            quantity: "1",
          },
        ],
      }),
    ).toEqual([
      "SO-20261225-0001",
      "C-0001",
      "Synthetic Trading",
      `PO-1 ${"9".repeat(80)}`,
      `PO-1 ${"9".repeat(55)}`,
      "I-0001",
      "27 inch monitor",
    ]);
  });

  it("leave a customer without a name out", () => {
    const words = ownWordsOf({
      orderNo: "SO-1",
      customerNo: "C-1",
      customerName: null,
      customerPoReference: "PO-1",
      lines: [],
    });
    expect(withoutWords("SO-1 for C-1", words)).toBe("**** for ***");
  });
});
