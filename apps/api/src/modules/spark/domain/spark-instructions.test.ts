import { describe, expect, it } from "vitest";
import {
  SPARK_INSTRUCTIONS,
  SPARK_PROMPT_VERSION,
  sparkInstructions,
} from "./spark-instructions.js";

describe("what the model is told about formatting", () => {
  it("allows bold, italic, code, lists and short paragraphs", () => {
    expect(SPARK_INSTRUCTIONS).toContain("**bold**");
    expect(SPARK_INSTRUCTIONS).toContain("bullet lists");
    expect(SPARK_INSTRUCTIONS).toContain("numbered lists");
  });

  it("forbids tables, links, images and HTML, and asks for ids as the tool returned them", () => {
    expect(SPARK_INSTRUCTIONS).toContain(
      "Do not use tables, links, images, HTML or long headings",
    );
    expect(SPARK_INSTRUCTIONS).toContain("exactly as the tool returned them");
  });

  it("says when to offer a place, that it opens nothing, and to write no address", () => {
    expect(SPARK_INSTRUCTIONS).toContain("call offer_to_open");
    expect(SPARK_INSTRUCTIONS).toContain("opens nothing and moves nobody");
    expect(SPARK_INSTRUCTIONS).toContain("never write a web address or a path");
  });

  it("sends every question on how a thing is done to the help guide, and forbids a step from memory", () => {
    expect(SPARK_INSTRUCTIONS).toContain(
      "asks how something is done, where something is, what a word means",
    );
    expect(SPARK_INSTRUCTIONS).toContain("call search_help");
    expect(SPARK_INSTRUCTIONS).toContain(
      "say that the help guide does not cover it",
    );
    expect(SPARK_INSTRUCTIONS).toContain(
      "Never describe a screen, a button or a step from memory.",
    );
  });

  it("leaves every decision to the person, and gives no advice on it", () => {
    expect(SPARK_INSTRUCTIONS).toContain(
      "give the facts a tool returned and say that the decision is theirs",
    );
    expect(SPARK_INSTRUCTIONS).toContain("Never advise for or against it.");
  });

  it("leaves the list and the count to the app, and asks for one search for each thing", () => {
    expect(SPARK_INSTRUCTIONS).toContain(
      "call find_documents with what the person named, once for each number or company",
    );
    expect(SPARK_INSTRUCTIONS).toContain("never list or count them");
  });

  it("claims no more than a search can know: what was searched for, and what was left out", () => {
    expect(SPARK_INSTRUCTIONS).toContain(
      "When a result says close, say first what you searched for and that no upload fits all of it, and never that the number does not exist",
    );
    expect(SPARK_INSTRUCTIONS).toContain(
      "When no search can follow a condition, such as overdue or unpaid, say that you left it out.",
    );
    expect(SPARK_INSTRUCTIONS).not.toContain("nothing matches exactly");
  });

  it("knows what Spark answers about, and sends a paper of an order to that order's page", () => {
    expect(SPARK_INSTRUCTIONS).toContain("the documents a person uploaded");
    expect(SPARK_INSTRUCTIONS).toContain(
      "The papers of an order are not uploads: they are on the Documents tab of the order's page.",
    );
    expect(SPARK_INSTRUCTIONS).toContain(
      "call offer_to_open for that order with the tab documents",
    );
  });

  it("has the version the cost report is keyed by moved on", () => {
    expect(SPARK_PROMPT_VERSION).toBe("spark-2027-01-v9");
  });
});

describe("the day that the model is told", () => {
  const lastLine = (at: string) =>
    sparkInstructions(new Date(at)).split("\n").at(-1);

  it("follows the rules, and leaves them as they are", () => {
    const told = sparkInstructions(new Date("2027-01-01T00:00:00Z"));
    expect(told.startsWith(`${SPARK_INSTRUCTIONS}\n`)).toBe(true);
  });

  it("is the day in Singapore, on both sides of its midnight", () => {
    expect(lastLine("2026-12-31T15:59:59Z")).toBe(
      "Today is 2026-12-31, a Thursday, in Singapore. A month without a year is the latest one that has begun.",
    );
    expect(lastLine("2026-12-31T16:00:00Z")).toContain(
      "Today is 2027-01-01, a Friday, in Singapore.",
    );
  });
});
