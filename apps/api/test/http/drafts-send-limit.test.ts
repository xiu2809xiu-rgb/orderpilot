import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  UNKNOWN_ID,
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// This file is about the limit, so it takes the whole budget of the route: the
// throttle counts every request, the refused ones too, and no other test of
// the send route may share an app with it.
describe("the send route's limit", () => {
  let h: SendHarness;

  beforeAll(async () => {
    h = await startSendHarness();
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("answers the eleventh send in a minute with 429 and sends nothing", async () => {
    const answers: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await h.send(UNKNOWN_ID, { version: 1 });
      answers.push(res.status);
      if (i === 10) expect(codeOf(res.body)).toBe("RATE_LIMITED");
    }
    expect(answers.slice(0, 10)).toEqual(Array<number>(10).fill(404));
    expect(answers[10]).toBe(429);
    expect(h.stub.connections).toBe(0);
  });
});
