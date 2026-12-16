import { describe, expect, it } from "vitest";
import { QuestionWindow, windowKeyOf } from "./question-window.js";

const T0 = Date.parse("2026-12-10T09:00:00.000Z");
const MINUTE = 60_000;

describe("the per-minute limit on questions", () => {
  it("lets a person ask up to the limit and refuses the next, saying how long to wait", () => {
    const window = new QuestionWindow(2, MINUTE);
    expect(window.take("a", T0).taken).toBe(true);
    expect(window.take("a", T0 + 10_000).taken).toBe(true);
    expect(window.take("a", T0 + 20_000)).toEqual({
      taken: false,
      // The oldest question leaves the minute at T0 + 60 s.
      retryAfterSeconds: 40,
    });
  });

  it("does not make two people share a limit", () => {
    const window = new QuestionWindow(1, MINUTE);
    expect(window.take("user:ann", T0).taken).toBe(true);
    expect(window.take("user:ann", T0 + 1).taken).toBe(false);
    expect(window.take("user:bo", T0 + 2).taken).toBe(true);
  });

  it("does not count a refused call: waiting out the first question is enough", () => {
    const window = new QuestionWindow(1, MINUTE);
    expect(window.take("a", T0).taken).toBe(true);
    for (let i = 1; i <= 20; i += 1) {
      expect(window.take("a", T0 + i * 1000).taken).toBe(false);
    }
    // Twenty refusals later the person is let in the moment the one question
    // leaves the minute, not a minute after the last refusal.
    expect(window.take("a", T0 + MINUTE + 1).taken).toBe(true);
  });

  it("gives a slot back when the question was not stored after all", () => {
    const window = new QuestionWindow(1, MINUTE);
    const first = window.take("a", T0);
    if (!first.taken) throw new Error("the first question must be taken");
    first.release();
    expect(window.take("a", T0 + 1).taken).toBe(true);
  });

  it("tells the wait in whole seconds, never zero", () => {
    const window = new QuestionWindow(1, MINUTE);
    window.take("a", T0);
    expect(window.take("a", T0 + MINUTE - 1)).toEqual({
      taken: false,
      retryAfterSeconds: 1,
    });
  });
});

describe("whom a question is counted for", () => {
  it("is the user for a real sign-in, the same across two sessions", () => {
    const one = windowKeyOf({ userId: "u1", sessionId: null });
    const two = windowKeyOf({ userId: "u1", sessionId: null });
    expect(one).toBe(two);
  });

  it("is the session for a demo sign-in, where one user is shared by every tester of a role", () => {
    const first = windowKeyOf({ userId: "demo-support", sessionId: "s1" });
    const second = windowKeyOf({ userId: "demo-support", sessionId: "s2" });
    expect(first).not.toBe(second);
  });
});
