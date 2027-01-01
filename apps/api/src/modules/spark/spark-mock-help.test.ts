import type { Role } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  SPARK_CANNOT_REPLY,
  SPARK_CANNOT_REPLY_WITH_UPLOADS,
  SPARK_UNREADABLE_REPLY,
} from "./spark-mock-answers.js";
import {
  helpSentenceOf,
  type HelpAsked,
  SPARK_CANNOT_ACT,
  SPARK_ONLY_CLOSE,
} from "./spark-mock-help.js";
import { SPARK_NO_UPLOADS } from "./spark-mock-order-papers.js";
import { findHelp, helpResultOf } from "./tools/spark-help-results.js";

const ASKED: HelpAsked = { toAct: false, uploads: false, forPapers: false };
/** What the mock says of what the guide really has on a question. */
const said = (
  question: string,
  role: Role = "SUPPORT",
  asked: Partial<HelpAsked> = {},
): string =>
  helpSentenceOf(helpResultOf(findHelp(question), role), {
    ...ASKED,
    ...asked,
  });

const page = {
  id: "a",
  title: "Do a thing",
  doneBy: ["Support"],
  doneByAsker: true,
  intro: null,
  steps: ["Press **One**."],
  note: null,
};
const saidOf = (changed: Partial<typeof page> | Record<string, unknown>) =>
  helpSentenceOf(
    { covered: true, words: [], pages: [{ ...page, ...changed }] },
    ASKED,
  );

describe("the mock's words for a page of the guide", () => {
  it("gives the title, the intro, numbered steps and the note, in that order", () => {
    expect(
      saidOf({
        intro: "It takes a minute.",
        steps: ["Press **One**.", "Press **Two**."],
        note: "It can be undone.",
      }),
    ).toBe(
      [
        "**Do a thing**",
        "It takes a minute.",
        "1. Press **One**.\n2. Press **Two**.",
        "It can be undone.",
      ].join("\n\n"),
    );
  });

  it("writes one step as a sentence, and leaves out what a page does not have", () => {
    expect(saidOf({})).toBe("**Do a thing**\n\nPress **One**.");
    expect(saidOf({ steps: [], intro: "It is so." })).toBe(
      "**Do a thing**\n\nIt is so.",
    );
  });

  it("tells a person whose job it is not whose it is, and gives no steps", () => {
    const others = { doneByAsker: false, note: "It can be undone." };
    expect(saidOf(others)).toBe(
      "**Do a thing**\n\nWho does this: Support. Your role does not.",
    );
    expect(
      saidOf({
        ...others,
        doneBy: ["Support", "Finance", "Logistics"],
        intro: "It takes a minute.",
      }),
    ).toBe(
      "**Do a thing**\n\nWho does this: Support, Finance and Logistics. Your role does not.\n\nIt takes a minute.",
    );
  });

  it("says the page as the guide has it", () => {
    const text = said("How do I cancel an order?");
    expect(text).toContain("**Cancel an order**");
    expect(text).toMatch(/^1\. .+\n2\. /mu);
  });

  it("says what a word means, and not the steps of the page about words", () => {
    expect(said("What is an SPR?")).toBe(
      "**SPR**: Stock purchase requisition. A request to buy stock that a management approver decides.",
    );
    const two = said("What is the difference between a PO and a PI?");
    expect(two).toMatch(/^\*\*PO\*\*: .+\n\n\*\*PI\*\*: .+$/u);
  });

  it("says that no page answers, and names those that come close", () => {
    const text = said("How do I reserve stock for a customer?");
    expect(text.startsWith(`${SPARK_ONLY_CLOSE}\n- `)).toBe(true);
    // Titles only: the steps of a page that does not answer would pass for an answer.
    expect(text).not.toMatch(/^\d\. /mu);
  });

  it("says what it can do when nothing comes close, naming uploads only to a person who has them", () => {
    expect(said("Hello")).toBe(SPARK_CANNOT_REPLY);
    expect(said("Hello", "SUPPORT", { uploads: true })).toBe(
      SPARK_CANNOT_REPLY_WITH_UPLOADS,
    );
  });

  it("says to a role that uploads nothing whose papers it can offer, when papers are asked for and no page answers", () => {
    const question = "Invoices from Halvorn in December";
    const forPapers = { forPapers: true };
    expect(said(question, "WAREHOUSE", forPapers)).toBe(SPARK_NO_UPLOADS);
    // What the guide does have comes first: a page, or what a word means.
    expect(
      said("documents that wait for review", "WAREHOUSE", forPapers),
    ).toContain("**Find a document you uploaded**");
    expect(said("What is an SPR?", "WAREHOUSE", forPapers)).toMatch(
      /^\*\*SPR\*\*/,
    );
    expect(said(question, "WAREHOUSE")).not.toBe(SPARK_NO_UPLOADS);
    expect(said(question, "SUPPORT", { ...forPapers, uploads: true })).not.toBe(
      SPARK_NO_UPLOADS,
    );
  });

  it("says first that it does nothing itself when it was told to act", () => {
    const text = said("Cancel an order", "SUPPORT", { toAct: true });
    expect(text.startsWith(`${SPARK_CANNOT_ACT}\n\n**Cancel an order**`)).toBe(
      true,
    );
    expect(said("Bake a cake", "SUPPORT", { toAct: true })).toBe(
      `${SPARK_CANNOT_ACT}\n\nThe help guide has no page on it either.`,
    );
  });

  it("says that it cannot read a result that is not the tool's", () => {
    for (const odd of [undefined, {}, { covered: true, pages: [] }, "text"]) {
      expect(helpSentenceOf(odd, { ...ASKED, toAct: true })).toBe(
        SPARK_UNREADABLE_REPLY,
      );
    }
  });
});
