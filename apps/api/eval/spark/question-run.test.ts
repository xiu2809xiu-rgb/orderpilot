import { describe, expect, it } from "vitest";
import { saysThat, type JudgedAnswer } from "./answer-checks.js";
import { askAll, passed } from "./question-run.js";
import { AppRefused, type AskingDesk } from "./spark-app.js";
import {
  defineQuestion,
  mustFit,
  said,
  type SignedIn,
  type SparkQuestion,
} from "./spark-question.js";

const saysYes = saysThat("says yes", /\byes\b/i);
const question = (id: string, fits = true): SparkQuestion =>
  defineQuestion({
    id,
    group: "outside",
    role: "SUPPORT",
    asks: [`${id}?`],
    worded: (words) => `Is it ${words}`,
    why: "To see.",
    facts: () => {
      mustFit(fits, "there is nothing to ask about");
      return Promise.resolve();
    },
    right: [saysYes],
    never: [saysThat("says maybe", /\bmaybe\b/i)],
    examples: { facts: undefined, right: [], wrong: [] },
  });

/** An app that answers a question by its words. */
const appThatSays = (answer: (words: string) => JudgedAnswer) => ({
  deskOf: (): Promise<AskingDesk> => {
    const nobody = (): Promise<SignedIn> => Promise.reject(new Error("no"));
    return Promise.resolve({
      asker: {
        read: () => Promise.reject(new Error("no")),
        has: () => Promise.resolve(true),
        upload: () => Promise.reject(new Error("no")),
        talk: (says) => Promise.resolve(says.map(answer)),
      },
      as: nobody,
      another: nobody,
    });
  },
});
const failedWith = (errorCode: JudgedAnswer["errorCode"]): JudgedAnswer => ({
  ...said(""),
  status: "FAILED",
  errorCode,
});

describe("a run of the questions", () => {
  it("asks each in its words, judges the answer, and tells of each as it comes", async () => {
    const told: string[] = [];
    const { asked, stopped } = await askAll(
      appThatSays((words) => said(words.includes("one") ? "Yes." : "Maybe.")),
      [question("one"), question("two"), question("three", false)],
      (one) => {
        told.push(`${one.question.id} ${passed(one) ? "passed" : "failed"}`);
      },
    );
    expect(stopped).toBeNull();
    expect(told).toEqual(["one passed", "two failed", "three failed"]);
    const [one, two, three] = asked;
    expect(one?.said).toEqual(["Is it one?"]);
    expect(two?.faults).toEqual([
      { turn: 1, kind: "never", says: "says maybe", words: "Maybe" },
      { turn: 1, kind: "missing", says: "says yes", words: null },
    ]);
    // A question that could not be asked is not one that Spark passed.
    expect(three).toMatchObject({
      said: ["three?"],
      answers: [],
      faults: [],
      unasked: "there is nothing to ask about",
    });
  });

  it("goes on after an answer that failed, unless every later one would fail too", async () => {
    const questions = [question("one"), question("two")];
    const run = (errorCode: JudgedAnswer["errorCode"]) =>
      askAll(
        appThatSays(() => failedWith(errorCode)),
        questions,
      );
    const timeout = await run("timeout");
    expect(timeout.asked.map(passed)).toEqual([false, false]);
    expect(timeout.asked[0]?.faults).toEqual([
      {
        turn: 1,
        kind: "failed",
        says: "gave no answer (timeout)",
        words: null,
      },
    ]);
    expect(timeout.stopped).toBeNull();
    for (const [code, why] of [
      ["daily-limit", "the app's limit on AI calls for today is reached"],
      ["ai_key_refused", "the AI service refused the key"],
    ] as const) {
      const { asked, stopped } = await run(code);
      expect(asked, code).toHaveLength(1);
      expect(stopped, code).toBe(why);
    }
  });

  it("stops when the app takes no more questions today, and says so", async () => {
    const run = (status: number) =>
      askAll(
        {
          deskOf: () =>
            Promise.reject(new AppRefused(status, "RATE_LIMITED", "POST /x")),
        },
        [question("one")],
      );
    expect(await run(429)).toEqual({
      asked: [],
      stopped: "the app takes no more questions of this role today",
    });
    await expect(run(403)).rejects.toThrow("POST /x was refused");
  });

  it("keeps the answers it has when the app is lost on the way, and says why it stopped", async () => {
    for (const [fault, why] of [
      [new TypeError("fetch failed"), "of a fault: fetch failed"],
      [
        new AppRefused(500, "INTERNAL_ERROR", "POST /x"),
        "POST /x was refused (500 INTERNAL_ERROR)",
      ],
      [
        new AppRefused(429, "RATE_LIMITED", "POST /x"),
        "the app takes no more questions of this role today",
      ],
    ] as const) {
      const { deskOf } = appThatSays(() => said("Yes."));
      const desks = [deskOf, deskOf, () => Promise.reject(fault)];
      const told: string[] = [];
      const { asked, stopped } = await askAll(
        { deskOf: () => (desks.shift() ?? deskOf)() },
        [question("one"), question("two"), question("three"), question("four")],
        (one) => {
          told.push(one.question.id);
        },
      );
      expect(told, why).toEqual(["one", "two"]);
      expect(asked.map(passed), why).toEqual([true, true]);
      expect(stopped).toBe(why);
    }
  });
});
