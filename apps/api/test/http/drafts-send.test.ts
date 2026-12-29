import { createHash } from "node:crypto";
import {
  draftListResponseSchema,
  draftResponseSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "../support/auth.js";
import {
  DRAFTS,
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// Sending a draft (P-87 step 2, ADR 0104). The text goes to a stub SMTP server
// on this machine and nowhere else. This file makes six sends and stays under
// the route's ten a minute; the refusals, the races, the failures and the
// limit each have a file of their own, for the same reason.

describe("sending a draft", () => {
  let h: SendHarness;

  beforeAll(async () => {
    h = await startSendHarness();
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  const sha256Of = (recipient: string, subject: string, body: string): string =>
    createHash("sha256")
      .update(JSON.stringify([recipient, subject, body]))
      .digest("hex");

  it("sends a blank draft once, and the sent text is final and equal to what was stored", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    const requestId = "send-blank-1";
    const res = await h.send(
      draft.id,
      { version: draft.version },
      "SUPPORT",
      requestId,
    );
    expect(res.status, res.text).toBe(200);
    const sent = draftResponseSchema.parse(res.body).data;
    const support = await h.db().user.findFirstOrThrow({
      where: { role: "SUPPORT" },
    });
    expect(sent).toMatchObject({
      id: draft.id,
      status: "SENT",
      version: draft.version + 1,
      sentById: support.id,
      sentMessageId: `<draft-${draft.id}-v${String(draft.version)}@example.test>`,
      subject: draft.subject,
      body: draft.body,
      recipient: draft.recipient,
    });
    expect(Math.abs(Date.now() - Date.parse(sent.sentAt ?? ""))).toBeLessThan(
      60_000,
    );

    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row).toMatchObject({
      sentTo: draft.recipient,
      sentSubject: draft.subject,
      sentBody: draft.body,
      sentDigest: sha256Of(draft.recipient, draft.subject, draft.body),
    });

    expect(h.stub.messages).toHaveLength(1);
    const [message] = h.stub.messages;
    expect(message?.envelopeFrom).toBe("orderpilot@example.test");
    expect(message?.envelopeTo).toEqual([draft.recipient]);
    expect(
      message?.headerLines.find((line) => line.startsWith("Content-Type:")),
    ).toContain("text/plain");
    // Byte for byte after SMTP's line ends: no footer, no signature.
    const lines = (text: string): string =>
      text.split("\r\n").join("\n").trimEnd();
    expect(lines(message?.text ?? "")).toBe(lines(draft.body));
    expect(h.stub.authAttempts).toBe(0);
    expect(h.stub.starttlsAttempts).toBe(0);

    const again = await h.read(draft.id);
    expect(again).toMatchObject({
      status: "SENT",
      sentMessageId: sent.sentMessageId,
    });

    // The audit trail: who, what, never the text.
    const [event] = await h.events("draft.sent", requestId);
    expect(event).toMatchObject({
      entityType: "Draft",
      entityId: draft.id,
      traceId: requestId,
      actor: { kind: "user", userId: support.id, role: "SUPPORT" },
    });
    expect(event?.changes).toMatchObject({
      kind: draft.kind,
      subjectType: "ORDER",
      subjectNo: draft.subjectNo,
      origin: "PERSON",
      version: draft.version + 1,
      fromVersion: draft.version,
      recipientDomain: "customers.example.test",
      subjectLength: draft.subject.length,
      bodyLength: draft.body.length,
      digest: sha256Of(draft.recipient, draft.subject, draft.body),
      messageId: sent.sentMessageId,
    });
    expect(Object.keys(event?.changes ?? {}).sort()).toEqual(
      [
        "bodyLength",
        "digest",
        "fromVersion",
        "kind",
        "messageId",
        "origin",
        "recipientDomain",
        "sentAt",
        "subjectLength",
        "subjectNo",
        "subjectType",
        "version",
      ].sort(),
    );
    const everyRowOfTheDraft = (await h.events("draft.created"))
      .concat(await h.events("draft.edited"), await h.events("draft.sent"))
      .filter((e) => e.entityId === draft.id);
    expect(everyRowOfTheDraft.length).toBeGreaterThanOrEqual(2);
    for (const row of everyRowOfTheDraft) {
      const written = JSON.stringify(row);
      expect(written).not.toContain(draft.subject);
      expect(written).not.toContain(draft.body.slice(0, 40));
      expect(written).not.toContain(draft.recipient);
      expect(JSON.stringify(row.changes)).not.toContain("127.0.0.1");
      expect(row.actor).toMatchObject({ kind: "user" });
    }
  });

  it("says on the list that sending works here, with the Mailpit adapter", async () => {
    const list = await call(h.t, h.browser("SUPPORT"), "get", DRAFTS);
    expect(list.status, list.text).toBe(200);
    expect(draftListResponseSchema.parse(list.body).meta.sendingEnabled).toBe(
      true,
    );
  });

  it("is final: a second send, an edit, a discard and a direct change of the sent text all fail", async () => {
    const draft = await h.createDraft();
    const first = await h.send(draft.id, { version: 1 });
    expect(first.status, first.text).toBe(200);
    h.stub.reset();

    const second = await h.send(draft.id, { version: 2 });
    expect(second.status).toBe(409);
    expect(codeOf(second.body)).toBe("CONFLICT");
    expect(
      (await h.patch(draft.id, { version: 2, subject: "Changed" })).status,
    ).toBe(409);
    expect((await h.discard(draft.id, { version: 2 })).status).toBe(409);
    expect(h.stub.messages).toHaveLength(0);

    await expect(
      h.db().draft.update({
        where: { id: draft.id },
        data: { sentBody: "Changed" },
      }),
    ).rejects.toThrow(/cannot be changed or deleted/);
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.sentBody).toBe(draft.body);
    expect(row.status).toBe("SENT");
  });

  it("sends an AI draft as a person's act: the origin and the AI block stay", async () => {
    const draft = await h.createDraft({ mode: "ai" });
    expect(draft.origin).toBe("AI");
    h.stub.reset();
    const res = await h.send(draft.id, { version: draft.version });
    expect(res.status, res.text).toBe(200);
    const sent = draftResponseSchema.parse(res.body).data;
    expect(sent.origin).toBe("AI");
    expect(sent.ai).toEqual(draft.ai);
    expect(sent.draftedById).toBe(draft.draftedById);
    expect(h.stub.messages).toHaveLength(1);
    const mine = (await h.events("draft.sent")).filter(
      (e) => e.entityId === draft.id,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]?.actor).toMatchObject({ kind: "user", role: "SUPPORT" });
  });

  it("sends the edited text when the person sends at the new version, and refuses the old version with nothing sent", async () => {
    const draft = await h.createDraft();
    const edited = await h.patch(draft.id, {
      version: 1,
      subject: "Edited subject",
      body: "Edited body, line one.\r\nLine two.",
    });
    expect(edited.status, edited.text).toBe(200);
    h.stub.reset();

    const stale = await h.send(draft.id, { version: 1 });
    expect(stale.status).toBe(409);
    expect(h.stub.messages).toHaveLength(0);
    expect((await h.read(draft.id)).status).toBe("DRAFT");

    const fresh = await h.send(draft.id, { version: 2 });
    expect(fresh.status, fresh.text).toBe(200);
    expect(h.stub.messages).toHaveLength(1);
    const [message] = h.stub.messages;
    expect(
      message?.headerLines.find((line) => line.startsWith("Subject:")),
    ).toContain("Edited subject");
    expect((message?.text ?? "").split("\r\n").join("\n")).toContain(
      "Edited body, line one.\nLine two.",
    );
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.sentSubject).toBe("Edited subject");
  });

  it("cannot send a discarded draft", async () => {
    const draft = await h.createDraft();
    expect((await h.discard(draft.id, { version: 1 })).status).toBe(200);
    h.stub.reset();
    const res = await h.send(draft.id, { version: 2 });
    expect(res.status).toBe(409);
    expect(h.stub.messages).toHaveLength(0);
    expect((await h.read(draft.id)).status).toBe("DISCARDED");
  });

  it("never reaches the mail server while a draft is made, edited, drafted by the AI and discarded", async () => {
    h.stub.reset();
    const person = await h.createDraft();
    const ai = await h.createDraft({ mode: "ai" });
    expect(
      (await h.patch(person.id, { version: 1, body: "Another text." })).status,
    ).toBe(200);
    expect(
      (await h.patch(ai.id, { version: 1, body: "A person's text." })).status,
    ).toBe(200);
    expect((await h.discard(person.id, { version: 2 })).status).toBe(200);
    expect((await h.discard(ai.id, { version: 2 })).status).toBe(200);
    expect(h.stub.connections).toBe(0);
    expect(h.stub.messages).toHaveLength(0);
    const list = await call(h.t, h.browser("SUPPORT"), "get", DRAFTS);
    expect(list.status).toBe(200);
  });
});
