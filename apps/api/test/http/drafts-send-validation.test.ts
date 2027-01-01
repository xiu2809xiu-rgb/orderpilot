import { errorEnvelopeSchema } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WRITE_STATUS } from "../../src/modules/drafts/domain/by-hand.js";
import { call } from "../support/auth.js";
import {
  DRAFTS,
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// What the send route takes: a version in the body of the request, and a text
// that is ready. Ten sends, which is what the route allows in a minute.
describe("what can be sent", () => {
  let h: SendHarness;
  let id = "";

  beforeAll(async () => {
    h = await startSendHarness();
    id = (await h.createDraft()).id;
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("is not a text with a note to its writer, until the note is gone", async () => {
    const draft = await h.createDraft();
    const write = async (version: number, body: string) => {
      expect((await h.patch(draft.id, { version, body })).status).toBe(200);
    };
    await write(1, `Hello,\n\n${WRITE_STATUS}\n\nKind regards`);
    const refused = await h.send(draft.id, { version: 2 }, "SUPPORT", "a-note");
    expect(refused.status).toBe(400);
    expect(errorEnvelopeSchema.parse(refused.body).error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: [
        {
          path: "body",
          message:
            "The text still has a note in brackets for the person who writes it.",
        },
      ],
    });
    const [refusal] = await h.events("draft.refused", "a-note");
    expect(refusal?.changes).toMatchObject({ rule: "note-to-writer" });
    expect(h.stub.connections).toBe(0);
    expect((await h.read(draft.id)).status).toBe("DRAFT");

    await write(2, "Hello,\n\nYour order ships soon.\n\nKind regards");
    expect((await h.send(draft.id, { version: 3 })).status).toBe(200);
    expect(h.stub.connections).toBe(1);
  });

  it("is 400 for no body, an empty one, version 0, a string version, and any key but the version", async () => {
    const connections = h.stub.connections;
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
    expect(h.stub.connections).toBe(connections);
    const row = await h.db().draft.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "DRAFT", version: 1, sentById: null });
    expect(
      (await call(h.t, h.browser("SUPPORT"), "get", `${DRAFTS}/${id}`)).status,
    ).toBe(200);
  });
});
