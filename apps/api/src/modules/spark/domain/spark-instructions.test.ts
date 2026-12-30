import { describe, expect, it } from "vitest";
import {
  SPARK_INSTRUCTIONS,
  SPARK_PROMPT_VERSION,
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

  it("has the version the cost report is keyed by moved on", () => {
    expect(SPARK_PROMPT_VERSION).toBe("spark-2026-12-v7");
  });
});
