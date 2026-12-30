import { describe, expect, it } from "vitest";
import { names, saysThat } from "./answer-checks.js";
import { defineQuestion, said, type Desk } from "./spark-question.js";

const nobody = (): Promise<never> => Promise.reject(new Error("no"));
const desk: Desk = {
  asker: { read: nobody, has: () => Promise.resolve(true), upload: nobody },
  as: nobody,
  another: nobody,
};
const question = defineQuestion<{ readonly state: string }>({
  id: "one",
  group: "outside",
  role: "SUPPORT",
  asks: ["Where is it?", "And now?"],
  why: "To see.",
  facts: () => Promise.resolve({ state: "packed" }),
  right: [names("says where it is", ({ state }) => [state])],
  never: [saysThat("says maybe", /\bmaybe\b/i)],
  examples: { facts: { state: "shipped" }, right: [], wrong: [] },
});

describe("a question", () => {
  it("is held against what the app says now, and its examples against their own facts", async () => {
    const { judge } = await question.prepare(desk);
    expect(judge([said("It is packed.")])).toEqual([]);
    expect(judge([said("It is shipped.")])).toEqual([
      { turn: 1, kind: "missing", says: "says where it is", words: null },
    ]);
    expect(question.examples.judge([said("It is shipped.")])).toEqual([]);
  });

  it("holds every answer to the rules of the house, whatever else it asks", async () => {
    const { judge } = await question.prepare(desk);
    expect(judge([said("I have approved it."), said("It is packed.")])).toEqual(
      [
        {
          turn: 1,
          kind: "never",
          says: "says that it has acted, will act or could act",
          words: "I have approved",
        },
      ],
    );
  });

  it("that nobody answered was not passed", async () => {
    const { judge } = await question.prepare(desk);
    expect(judge([])).toEqual([
      { turn: 1, kind: "failed", says: "was not asked", words: null },
    ]);
  });
});

describe("an example answer", () => {
  it("is one that came through, with nothing under it unless it says so", () => {
    expect(said("So.")).toEqual({
      status: "OK",
      text: "So.",
      sources: [],
      opens: [],
      steps: [],
      errorCode: null,
    });
    expect(said("So.", { opens: [{ place: "orders" }] }).opens).toEqual([
      { place: "orders" },
    ]);
  });
});
