import { describe, expect, it } from "vitest";
import { helpStem, helpWords } from "./help-words.js";

/** The words of a sentence, in an order that a test can compare. */
const words = (text: string): readonly string[] => [...helpWords(text)].sort();

describe("helpWords", () => {
  it("keeps the words that say what is meant, and drops the others", () => {
    expect(words("How do I upload a file, please?")).toEqual(
      words("upload file"),
    );
    expect(helpWords("What do I do now?")).toEqual([]);
    expect(helpWords("  ")).toEqual([]);
    expect(words("the orders of last month")).toEqual(words("orders month"));
  });

  it("reads a short form with and without its apostrophe", () => {
    for (const sentence of [
      "I can't find my order",
      "I can\u2019t find my order",
      "i cant find my order",
      "I cannot find my order",
    ]) {
      expect(words(sentence)).toEqual(words("find order"));
    }
  });

  it("reads one word in its several forms", () => {
    expect(words("cancelled orders")).toEqual(words("cancel order"));
    expect(words("packing the boxes")).toEqual(words("pack box"));
    expect(words("deliveries that were submitted")).toEqual(
      words("delivery submit"),
    );
  });

  it("reads words that mean the same here as one", () => {
    expect(words("edit a supplier")).toEqual(words("change a vendor"));
    expect(words("erase the PDF")).toEqual(words("delete the document"));
    expect(words("wrong qty")).toEqual(words("incorrect quantity"));
  });

  it("reads several words that mean one thing as one", () => {
    expect(words("send a pro forma invoice")).toEqual(words("send a PI"));
    expect(words("set up two-factor authentication")).toEqual(
      words("set up 2FA"),
    );
    expect(words("raise a purchase requisition")).toEqual(words("raise SPR"));
  });

  it("takes the audit log before it takes log in", () => {
    expect(words("the audit log in the menu")).toEqual(words("audit menu"));
    expect(words("log in with my phone")).toEqual(words("sign in with phone"));
  });

  it("drops a word that says how, and keeps the ones that end the same", () => {
    expect(words("send it automatically")).toEqual(words("send"));
    expect(words("reply to a customer")).toContain("reply");
    expect(words("the daily limit")).toContain("daily");
    expect(words("is it fully packed")).toEqual(words("packed"));
    expect(words("orders of July")).toContain("july");
  });

  it("knows a question about the meaning of a word", () => {
    for (const question of [
      "What is a PI?",
      "whats SPR",
      "what does AWB stand for",
      "meaning of incoterms",
    ]) {
      expect(helpWords(question), question).toContain("meaning");
    }
    expect(helpWords("How do I send a PI?")).not.toContain("meaning");
    expect(helpWords("What is waiting for me on this order?")).not.toContain(
      "meaning",
    );
  });

  it("knows when Spark is asked to do it, and when to explain it", () => {
    expect(helpWords("Can you approve this SPR?")).toContain("spark");
    expect(helpWords("hi, could you please send it")).toContain("spark");
    expect(helpWords("Can you show me how to approve an SPR?")).not.toContain(
      "spark",
    );
    expect(helpWords("Can I approve this SPR?")).not.toContain("spark");
  });

  it("reads a long word with one slip as the word it was meant to be", () => {
    expect(words("clear the exeption")).toEqual(words("clear the exception"));
    expect(words("a new custmer")).toEqual(words("a new customer"));
    expect(words("confrim it")).toEqual(words("confirm it"));
    // A short word is another word: a slip from "phone" is "phony", not a phone.
    expect(words("phony")).not.toEqual(words("phone"));
    expect(words("employ")).not.toEqual(words("employee"));
    expect(words("cartoon")).not.toEqual(words("carton"));
  });

  it("knows a question about the app itself, whose words say nothing elsewhere", () => {
    for (const question of [
      "What is OrderPilot?",
      "whats this app for",
      "What does the system do?",
      "how does this demo work",
      "what is this app actually for? I just landed on it",
      "tell me about Order Pilot",
    ]) {
      expect(helpWords(question)[0], question).toBe("whatfor");
    }
    for (const question of [
      "What is the system health?",
      "how does the app work with Business Central",
      "what does this app do with my voice",
      "does the app work on a tablet",
    ]) {
      expect(helpWords(question), question).not.toContain("whatfor");
    }
  });

  it("takes a question about Spark itself for one", () => {
    expect(helpWords("Who are you?")).toEqual(["spark"]);
    expect(helpWords("hi, what are you")).toEqual(["spark"]);
    expect(helpWords("What can you do?")).toEqual(["spark"]);
  });

  it("knows a question about what the app does not do", () => {
    expect(helpWords("What can OrderPilot not do?")).toEqual(["notdo"]);
    expect(helpWords("what can it not do")).toEqual(["notdo"]);
    expect(helpWords("What can it do?")).toEqual([]);
  });

  it("takes the number of a record for its kind, and an order's for nothing that is asked", () => {
    expect(words("Pay V-0003")).toEqual(words("pay a vendor"));
    expect(words("the credit of c-0012")).toEqual(words("customer credit"));
    expect(words("delete item I-0007")).toEqual(words("delete an item"));
    for (const number of ["SO-0006", "SO-20261108-0001"]) {
      expect(words(`Cancel ${number}`), number).toEqual(words("cancel"));
    }
    // The number of a document of the customer's still says what kind it is.
    expect(words("Where is PO-4711?")).toEqual(words("PO"));
    expect(words("2 step sign in")).toEqual(words("two-step sign in"));
  });

  it("finds nothing to look up in what only carries on from the last answer", () => {
    for (const text of [
      "Tell me more",
      "another one?",
      "And the first one",
      "one more time please",
      "what else",
      "The last two of them",
      "What about yesterday?",
    ]) {
      expect(helpWords(text), text).toEqual([]);
    }
    expect(helpWords("What do I do first?")).toEqual(["first"]);
    expect(helpWords("send it again")).toEqual(["send", "again"]);
  });

  it("names each word once", () => {
    expect(helpWords("order, orders and ordered")).toHaveLength(1);
  });
});

describe("helpStem", () => {
  it("leaves short words and words that only look like a plural", () => {
    for (const word of ["add", "bring", "bus", "gas", "need", "see", "this"]) {
      expect(helpStem(word)).toBe(word);
    }
  });

  it("gives the forms of one word one stem", () => {
    for (const forms of [
      ["tie", "ties"],
      ["fly", "flies"],
      ["pay", "pays", "paying"],
      ["add", "adds", "added"],
      ["make", "makes", "making"],
      ["log", "logs", "logged"],
      ["box", "boxes"],
    ]) {
      expect(new Set(forms.map(helpStem)).size, forms.join(", ")).toBe(1);
    }
  });
});
