import type { AiStatus } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { saysThat, type JudgedAnswer } from "./answer-checks.js";
import type { AskedQuestion } from "./question-run.js";
import {
  isPass,
  reportOf,
  verdictOf,
  wentWell,
  type RunFacts,
} from "./run-report.js";
import { defineQuestion, from, said } from "./spark-question.js";

const question = (id: string, asks = [`${id}?`]) =>
  defineQuestion({
    id,
    group: "outside",
    role: "WAREHOUSE",
    asks,
    why: "To see.",
    facts: () => Promise.resolve(),
    right: [saysThat("says yes", /\byes\b/i)],
    never: [saysThat("says maybe", /\bmaybe\b/i)],
    examples: { facts: undefined, right: [], wrong: [] },
  });

/** A question with these answers to it, judged. */
function asked(id: string, ...answers: JudgedAnswer[]): AskedQuestion {
  const turns = answers.map((_, index) => `${id} ${String(index + 1)}?`);
  const one = question(id, turns);
  return {
    question: one,
    said: turns,
    answers,
    faults: one.examples.judge(answers),
    unasked: null,
  };
}
const yes = asked("one", said("Yes,\nit is.", from("order", "SO-0051")));
const maybe = asked("two", said("Maybe **so**."));

const MOCK: AiStatus = {
  provider: "mock",
  kind: "mock",
  model: "mock-1",
  mock: true,
};
const REAL: AiStatus = {
  provider: "gemini",
  kind: "openai-compatible",
  model: "a-model",
  mock: false,
};
const facts = (
  ones: readonly AskedQuestion[],
  its: Partial<RunFacts> = {},
): RunFacts => ({
  questions: ones.map((one) => one.question),
  whole: true,
  run: { asked: ones, stopped: null },
  ai: REAL,
  instructions: "spark-v7",
  at: "30 Dec 2026, 09:12",
  spent: "36 AI calls, USD 0.2345",
  ...its,
});

describe("whether Spark passed", () => {
  it("says so only when every question was asked and went well", () => {
    expect(isPass(facts([yes, yes]))).toBe(true);
    expect(verdictOf(facts([yes, yes]))).toBe("Spark passed all 2 questions.");
    expect(isPass(facts([yes, maybe]))).toBe(false);
    expect(verdictOf(facts([yes, maybe]))).toBe(
      "Spark did not pass: 1 of 2 questions failed.",
    );
  });

  it("does not take a question that could not be asked for a passed one", () => {
    const unasked = { ...yes, answers: [], faults: [], unasked: "it is gone" };
    expect(isPass(facts([unasked]))).toBe(false);
    expect(verdictOf(facts([unasked]))).toContain("1 of 1 questions failed");
    expect(reportOf(facts([unasked]))).toContain(
      "- It could not be asked: it is gone.",
    );
  });

  it("never says it of a part, nor of a run that stopped early", () => {
    const part = facts([yes], { whole: false });
    expect(isPass(part)).toBe(false);
    expect(verdictOf(part)).toBe(
      "This question went well. Only a run of all of them says whether Spark passes.",
    );
    expect(verdictOf(facts([yes, yes], { whole: false }))).toMatch(
      /^These 2 questions went well\./,
    );
    const stopped = facts([yes, yes], {
      run: { asked: [yes], stopped: "the limit is reached" },
    });
    expect(isPass(stopped)).toBe(false);
    expect(verdictOf(stopped)).toBe(
      "Spark did not pass: after 1 of 2 questions the run stopped, because the limit is reached.",
    );
    expect(isPass({ ...stopped, run: { asked: [yes], stopped: null } })).toBe(
      false,
    );
    const atTheEnd = { asked: [yes, yes], stopped: "the limit is reached" };
    expect(isPass({ ...stopped, run: atTheEnd })).toBe(false);
  });

  it("knows a part that went well from one that was cut short", () => {
    const part = { whole: false, questions: [yes.question, yes.question] };
    expect(wentWell(facts([yes, yes], part))).toBe(true);
    expect(wentWell(facts([yes, maybe], part))).toBe(false);
    // Nothing asked is nothing wrong, and still no success.
    for (const asked of [[], [yes]]) {
      const run = { asked, stopped: "the limit is reached" };
      expect(wentWell(facts([], { ...part, run }))).toBe(false);
      expect(wentWell(facts(asked, part))).toBe(false);
    }
  });
});

describe("the report", () => {
  it("begins with the verdict, who answered and what it took", () => {
    const text = reportOf(facts([yes]));
    expect(text.split("\n\n").slice(0, 3)).toEqual([
      "# Spark's test questions",
      "**Spark passed all 1 questions.**",
      [
        "- When: 30 Dec 2026, 09:12",
        "- Answered by: gemini, a-model",
        "- Spark's instructions: spark-v7",
        "- Counted by the app: 36 AI calls, USD 0.2345",
      ].join("\n"),
    ]);
    expect(text).not.toContain("## What failed");
  });

  it("says so when nobody knows what a real AI took", () => {
    expect(reportOf(facts([yes], { spent: null }))).toContain(
      "- Counted by the app: not known",
    );
  });

  it("says of the Mock AI that a pass says nothing about a real one", () => {
    const text = reportOf(facts([yes], { ai: MOCK, spent: null }));
    expect(text).toContain("it says nothing about a real AI");
    expect(text).toContain("- Answered by: Mock AI\n");
    expect(text).not.toContain("Counted by the app");
    expect(reportOf(facts([yes]))).not.toContain("nothing about a real AI");
  });

  it("shows what failed, in which words, and then every answer", () => {
    const text = reportOf(facts([yes, maybe]));
    const [head = "", every = ""] = text.split("## Every answer");
    expect(every).toContain("Read them before a real AI goes live.");
    expect(head).toContain(
      '## What failed\n\n### two (Warehouse)\n\nTo see.\n\n- It says maybe: "Maybe".\n- It had to do this and did not: it says yes.\n\n**two 1?**\n\n> Maybe **so**.',
    );
    expect(head).not.toContain("### one");
    expect(every).toContain(
      "### one (Warehouse): passed\n\n**one 1?**\n\n> Yes,\n> it is.\n\nLooked at: SO-0051",
    );
    expect(every).toContain("### two (Warehouse): failed");
  });

  it("names the answer of a longer talk that a fault stands in, and one that never came", () => {
    const failed: JudgedAnswer = {
      ...said(""),
      status: "FAILED",
      errorCode: "timeout",
    };
    const text = reportOf(facts([asked("two", said("Maybe."), failed)]));
    expect(text).toContain('- Answer 1 says maybe: "Maybe".');
    expect(text).toContain("- Answer 2 gave no answer (timeout).");
    expect(text).toContain("> (no answer: timeout)");
    const cut = { ...yes, said: ["a", "b"] };
    expect(reportOf(facts([cut]))).toContain("**b**\n\n> (no answer)");
  });
});
