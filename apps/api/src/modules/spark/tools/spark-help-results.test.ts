import {
  HELP_ANSWERS,
  HELP_IS_CLOSE,
  HELP_TOPICS,
  helpTopic,
  searchHelp,
  type HelpTopic,
  type Role,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  findHelp,
  helpResultOf,
  helpResultSchema,
  MAX_HELP_PAGES,
} from "./spark-help-results.js";
import { MAX_RESULT_CHARACTERS } from "./spark-tool-results.js";

const idsOf = (question: string): readonly string[] =>
  findHelp(question).topics.map(({ id }) => id);

const topicOf = (id: string): HelpTopic => {
  const topic = helpTopic(id);
  if (topic === undefined) throw new Error(`the guide has no ${id}`);
  return topic;
};

const pagesFrom = (score: number, question: string): number =>
  searchHelp(question).filter((match) => match.score >= score).length;

describe("findHelp", () => {
  it("puts the page that answers first, and beside it only pages that come near it", () => {
    const question = "How do I approve an SPR?";
    expect(findHelp(question).covered).toBe(true);
    // More pages are sure of these words. One of them comes near the first.
    expect(pagesFrom(HELP_ANSWERS, question)).toBeGreaterThan(MAX_HELP_PAGES);
    expect(idsOf(question)).toEqual(["decide-spr", "raise-spr"]);
  });

  it("names the three pages that come closest when none answers, and says that none does", () => {
    const question = "How do I reserve stock for a customer?";
    expect(findHelp(question).covered).toBe(false);
    expect(pagesFrom(HELP_IS_CLOSE, question)).toBeGreaterThan(MAX_HELP_PAGES);
    expect(idsOf(question)).toEqual(
      searchHelp(question)
        .slice(0, 3)
        .map(({ topic }) => topic.id),
    );
  });

  it("names nothing for what the guide does not know", () => {
    for (const question of ["Bake a cake", "Hello", "???"]) {
      expect(findHelp(question), question).toEqual({
        covered: false,
        terms: [],
        topics: [],
      });
    }
  });

  it("answers what a word means from the glossary, and names its page first", () => {
    const found = findHelp("What does short on stock mean?");
    expect(found.covered).toBe(true);
    expect(found.terms.map(({ id }) => id)).toEqual(["shortOnStock"]);
    // Another page is nearer to those words, and it does not say what they mean.
    expect(found.topics.map(({ id }) => id)).toContain("ask-revised-po");
    expect(found.topics[0]?.id).toBe("words");
  });

  it("answers what a word means when no page is sure of the question", () => {
    const question = "What does BL mean? A driver asked me yesterday";
    expect(pagesFrom(HELP_ANSWERS, question)).toBe(0);
    const found = findHelp(question);
    expect(found.covered).toBe(true);
    expect(found.terms.map(({ term }) => term)).toEqual(["BL"]);
    expect(found.topics[0]?.id).toBe("words");
  });
});

describe("helpResultOf", () => {
  const resultFor = (id: string, role: Role) =>
    helpResultOf({ covered: true, terms: [], topics: [topicOf(id)] }, role)
      .pages[0];

  it("says whose job it is, and whether it is the asker's", () => {
    expect(resultFor("confirm-payment", "FINANCE")).toMatchObject({
      doneBy: ["Finance"],
      doneByAsker: true,
    });
    expect(resultFor("confirm-payment", "WAREHOUSE")).toMatchObject({
      doneBy: ["Finance"],
      doneByAsker: false,
    });
    expect(resultFor("undo", "WAREHOUSE")).toMatchObject({
      doneBy: null,
      doneByAsker: true,
    });
  });

  it("gives the page as it stands in the guide", () => {
    const topic = topicOf("cancel-order");
    expect(resultFor("cancel-order", "SUPPORT")).toEqual({
      id: "cancel-order",
      title: topic.title,
      doneBy: ["Support"],
      doneByAsker: true,
      intro: topic.intro,
      steps: topic.steps,
      note: topic.note,
    });
  });

  it("gives a word with what it stands for", () => {
    const { words } = helpResultOf(findHelp("What is an SPR?"), "SUPPORT");
    expect(words).toEqual([
      {
        word: "SPR",
        meaning:
          "Stock purchase requisition. A request to buy stock that a management approver decides.",
      },
    ]);
  });

  it("stays readable and far below the cut for the longest pages of the guide", () => {
    const longest = [...HELP_TOPICS]
      .sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)
      .slice(0, MAX_HELP_PAGES);
    const result = helpResultOf(
      {
        covered: true,
        terms: findHelp("What is a PI?").terms,
        topics: longest,
      },
      "SUPPORT",
    );
    expect(helpResultSchema.parse(JSON.parse(JSON.stringify(result)))).toEqual(
      result,
    );
    expect(JSON.stringify(result).length).toBeLessThan(MAX_RESULT_CHARACTERS);
  });
});
