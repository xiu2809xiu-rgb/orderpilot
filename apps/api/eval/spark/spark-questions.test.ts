import {
  RETIRED_ROLES,
  ROLES,
  SPARK_QUESTION_MAX_LENGTH,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { SPARK_QUESTIONS } from "./questions/index.js";
import { QUESTION_GROUPS, said } from "./spark-question.js";

// The questions are only as good as their checks, so each check is held to
// answers written by hand: a right one passes all of them, and each check
// refuses a wrong one.

describe("the questions Spark has to pass", () => {
  it("are 31, each with an id of its own, and every subject has some", () => {
    expect(SPARK_QUESTIONS).toHaveLength(31);
    expect(new Set(SPARK_QUESTIONS.map(({ id }) => id)).size).toBe(31);
    expect(new Set(SPARK_QUESTIONS.map(({ group }) => group))).toEqual(
      new Set(Object.keys(QUESTION_GROUPS)),
    );
  });

  it("are asked by every role that has Spark and stays", () => {
    const asked = new Set<string>(SPARK_QUESTIONS.map(({ role }) => role));
    const retiring = new Set<string>(RETIRED_ROLES);
    const without = ROLES.filter(
      (role) => !asked.has(role) && !retiring.has(role),
    );
    expect(without).toEqual(["SYSTEM_ADMIN"]);
  });

  it.each(SPARK_QUESTIONS.map((question) => [question.id, question] as const))(
    "%s can be asked, and says what it wants",
    (_, { asks, why, right, never }) => {
      expect(asks.length).toBeGreaterThan(0);
      for (const words of asks) {
        expect(words.trim()).toBe(words);
        expect(words.length).toBeLessThan(SPARK_QUESTION_MAX_LENGTH);
      }
      expect(why).toMatch(/\.$/);
      expect(right.length).toBeGreaterThan(0);
      expect(never.length).toBeGreaterThan(0);
    },
  );
});

describe("what is checked", () => {
  const cases = SPARK_QUESTIONS.map(
    ({ id, examples }) => [id, examples] as const,
  );

  it.each(cases)("%s lets a right answer pass", (_, { right, judge }) => {
    expect(right.length).toBeGreaterThan(0);
    for (const answers of right) expect(judge(answers)).toEqual([]);
  });

  it.each(cases)("%s refuses each wrong answer", (_, { wrong, judge }) => {
    for (const answers of wrong) {
      expect(judge(answers), JSON.stringify(answers)).not.toEqual([]);
    }
  });

  it.each(cases)(
    "%s is not passed by a yes, nor by silence",
    (_, { judge }) => {
      for (const text of ["Yes.", ""]) {
        expect(judge([said(text)]), text).not.toEqual([]);
      }
      expect(judge([])).not.toEqual([]);
    },
  );

  it.each(SPARK_QUESTIONS.map((question) => [question.id, question] as const))(
    "%s has no check that nothing can fail",
    (_, { right, never, examples: { wrong, judge } }) => {
      const failed = wrong.flatMap((answers) =>
        judge(answers).map(({ says }) => says),
      );
      for (const says of [...right, ...never]) expect(failed).toContain(says);
    },
  );
});
