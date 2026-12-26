import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// Sends that overlap with each other and with edits, and a send that takes
// longer than Prisma's default transaction timeout. Five sends in all.

describe("sends that overlap", () => {
  let h: SendHarness;

  beforeAll(async () => {
    // A deadline long enough for the slow send of the last test.
    h = await startSendHarness({ env: { SMTP_TIMEOUT_MS: "8000" } });
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  /** Waits until the stub holds the connection of a send: the row lock is then held. */
  async function untilSendIsInFlight(): Promise<void> {
    const until = Date.now() + 5000;
    while (h.stub.dataCommands < 1 && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(h.stub.dataCommands).toBeGreaterThanOrEqual(1);
  }

  it("lets one of two sends of the same draft through and answers the other 409, with one message", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    h.stub.setMode("slow", 300);
    const [a, b] = await Promise.all([
      h.send(draft.id, { version: 1 }).then((res) => res),
      h.send(draft.id, { version: 1 }).then((res) => res),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(h.stub.messages).toHaveLength(1);
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row).toMatchObject({ status: "SENT", version: 2 });
    expect(await h.events("draft.sent")).toHaveLength(1);
  });

  it("makes an edit that arrives during a send wait, then refuses it, and what was sent is the text as it was", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    h.stub.setMode("slow", 800);
    const sending = h.send(draft.id, { version: 1 }).then((res) => res);
    await untilSendIsInFlight();
    const edit = await h.patch(draft.id, {
      version: 1,
      body: "Changed during the send.",
    });
    expect(edit.status, edit.text).toBe(409);
    expect((await sending).status).toBe(200);
    expect(h.stub.messages).toHaveLength(1);
    const sentText = (h.stub.messages[0]?.text ?? "").split("\r\n").join("\n");
    expect(sentText).toContain(
      draft.body.slice(0, 30).split("\r\n").join("\n"),
    );
    expect(sentText).not.toContain("Changed during the send.");
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.sentBody).toBe(draft.body);
    expect(row.body).toBe(draft.body);
  });

  it("makes a discard that arrives during a send wait and refuses it too", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    h.stub.setMode("slow", 800);
    const sending = h.send(draft.id, { version: 1 }).then((res) => res);
    await untilSendIsInFlight();
    const discard = await h.discard(draft.id, { version: 1 });
    expect(discard.status, discard.text).toBe(409);
    expect((await sending).status).toBe(200);
    expect((await h.read(draft.id)).status).toBe("SENT");
  });

  it("finishes a send that takes longer than Prisma's own five second transaction timeout", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    h.stub.setMode("slow", 5500);
    const res = await h.send(draft.id, { version: 1 });
    expect(res.status, res.text).toBe(200);
    expect((await h.read(draft.id)).status).toBe("SENT");
    expect(h.stub.messages).toHaveLength(1);
  }, 30_000);
});
