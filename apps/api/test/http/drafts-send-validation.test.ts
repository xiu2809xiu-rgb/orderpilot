import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "../support/auth.js";
import {
  DRAFTS,
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// What the send route takes in its body. Eight sends, under the route's ten a minute.
describe("the body of a send", () => {
  let h: SendHarness;
  let id = "";

  beforeAll(async () => {
    h = await startSendHarness();
    id = (await h.createDraft()).id;
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("is 400 for no body, an empty one, version 0, a string version, and any key but the version", async () => {
    const bodies: (object | undefined)[] = [
      undefined,
      {},
      { version: 0 },
      { version: "1" },
      { version: 1, to: "someone@example.com" },
      { version: 1, subject: "Changed" },
      { version: 1, body: "Changed" },
      { version: 1, status: "SENT" },
    ];
    for (const body of bodies) {
      const res = await h.send(id, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(codeOf(res.body)).toBe("VALIDATION_FAILED");
    }
    // Nothing was sent and the draft is as it was.
    expect(h.stub.connections).toBe(0);
    const row = await h.db().draft.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "DRAFT", version: 1, sentById: null });
    expect(
      (await call(h.t, h.browser("SUPPORT"), "get", `${DRAFTS}/${id}`)).status,
    ).toBe(200);
  });
});
