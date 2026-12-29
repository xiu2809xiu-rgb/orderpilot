import { describe, expect, it } from "vitest";
import { HELP_ANSWERS, HELP_IS_CLOSE, helpSearch } from "./help-search.js";
import type { HelpTopicText } from "./help-topic.js";

const page = (
  id: string,
  title: string,
  asks: readonly string[] = [],
  steps: readonly string[] = ["Press it."],
): HelpTopicText => ({
  id,
  group: "orders",
  title,
  asks,
  roles: "everyone",
  page: "orders",
  steps,
});

const GUIDE = [
  page("upload", "Upload a document", ["send in a purchase order"]),
  page("delete", "Delete a document you uploaded"),
  page("print", "Print a list", ["export a list to Excel"]),
  page(
    "stock",
    "Check the stock of an item",
    [],
    ["Press the row to see the delivery."],
  ),
  page("pack", "Mark an order as packed"),
];
const search = helpSearch(GUIDE);
const best = (question: string) => search(question)[0];
const idOf = (question: string) => {
  const found = best(question);
  return found !== undefined && found.score >= HELP_ANSWERS
    ? found.topic.id
    : undefined;
};

describe("helpSearch", () => {
  it("is sure of a page whose own words are asked for", () => {
    for (const { title, asks, id } of GUIDE) {
      for (const wording of [title, ...asks]) {
        expect(best(wording)?.topic.id, wording).toBe(id);
        expect(best(wording)?.score, wording).toBe(1);
      }
    }
  });

  it("puts the best page first, each page once", () => {
    const found = search("How do I delete a document?");
    expect(found.map(({ topic }) => topic.id)).toEqual(["delete", "upload"]);
    expect(found[0]?.score).toBeGreaterThan(found[1]?.score ?? 1);
  });

  it("lets a word that no page has speak against every page", () => {
    // "Delete" alone is on a page. A holiday is not.
    expect(idOf("delete a document")).toBe("delete");
    expect(idOf("delete a holiday")).toBeUndefined();
    expect(idOf("print a boarding pass")).toBeUndefined();
  });

  it("finds nothing for a question without a word that counts", () => {
    expect(search("")).toEqual([]);
    expect(search("what do I do now?")).toEqual([]);
    expect(search("horoscope")).toEqual([]);
  });

  it("reads a long story by the words that matter", () => {
    expect(
      idOf(
        "hi, so I sent the wrong thing this morning and now I would like to delete the document that I uploaded, is that possible",
      ),
    ).toBe("delete");
  });

  it("forgives one slip in a word of five letters or more", () => {
    expect(idOf("uplaod a document")).toBe("upload");
    expect(idOf("delte the document")).toBe("delete");
    // One changed letter in a short word makes another word: "stuck" is not "stock".
    expect(best("the stuck of an item")?.score).toBeLessThan(
      best("the stock of an item")?.score ?? 0,
    );
    expect(idOf("I am back")).toBeUndefined();
  });

  it("lets a word that the page uses elsewhere speak less against it", () => {
    const known = best("check the stock of an item in a delivery")?.score ?? 0;
    const unknown = best("check the stock of an item in a balloon")?.score ?? 0;
    expect(known).toBeGreaterThan(unknown);
    expect(known).toBeLessThan(1);
  });

  it("finds a page by the start of a word only while it is typed", () => {
    expect(search("uplo", true)[0]?.topic.id).toBe("upload");
    expect(search("uplo")).toEqual([]);
    // A space ends the word, and one letter is no word yet.
    expect(search("uplo ", true)).toEqual([]);
    expect(search("p", true)).toEqual([]);
  });

  it("reads a word that the guide has as it stands, not as the start or a slip of another", () => {
    const ids = (
      titles: readonly string[],
      question: string,
      typing: boolean,
    ) =>
      helpSearch(titles.map((title) => page(title, title)))(
        question,
        typing,
      ).map(({ topic }) => topic.id);
    const invoices = ["Send the PI", "Use a picture"];
    expect(ids(invoices, "pi", true)).toEqual(["Send the PI"]);
    expect(ids(invoices, "pic", true)).toEqual(["Use a picture"]);
    const cartons = ["Count the carton", "Print a carbon copy"];
    expect(ids(cartons, "carton", false)).toEqual(["Count the carton"]);
    // Only when the guide does not have the word may it be a slip of one.
    expect(ids(cartons.slice(1), "carton", false)).toEqual([
      "Print a carbon copy",
    ]);
  });

  it("asks more of a page that answers than of one that comes close", () => {
    expect(HELP_ANSWERS).toBeGreaterThan(HELP_IS_CLOSE);
    const close = best("print the document")?.score ?? 0;
    expect(close).toBeGreaterThanOrEqual(HELP_IS_CLOSE);
    expect(close).toBeLessThan(HELP_ANSWERS);
  });
});
