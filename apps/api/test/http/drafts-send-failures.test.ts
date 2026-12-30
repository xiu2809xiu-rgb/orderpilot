import {
  draftListResponseSchema,
  errorEnvelopeSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Mailer } from "../../src/modules/mail/mailer.js";
import { RefusingMailer } from "../../src/modules/mail/refusing-mailer.js";
import { call } from "../support/auth.js";
import { FakeSmtpServer } from "../support/fake-smtp-server.js";
import {
  DRAFTS,
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// A send that does not leave, and a send that a rule stops. Seven sends in
// this app and one in the second, under the route's ten a minute for each.

describe("a send that does not leave", () => {
  let h: SendHarness;
  let port = 0;

  beforeAll(async () => {
    // The app is pointed at a port where nothing listens yet: the stub is
    // started on it, stopped, and brought back later by the test that wants it.
    const stub = new FakeSmtpServer();
    await stub.start();
    port = stub.port;
    await stub.stop();
    h = await startSendHarness({
      stub,
      env: { SMTP_PORT: String(port), SMTP_TIMEOUT_MS: "500" },
    });
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  const unchanged = async (id: string) => {
    const row = await h.db().draft.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      status: "DRAFT",
      version: 1,
      sentById: null,
      sentAt: null,
      sentTo: null,
      sentSubject: null,
      sentBody: null,
      sentDigest: null,
      sentMessageId: null,
    });
  };

  it("answers 503 when the test inbox is down, keeps the draft, audits the reason, and sends it when the inbox is back", async () => {
    const draft = await h.createDraft();
    const requestId = "down-1";
    const res = await h.send(draft.id, { version: 1 }, "SUPPORT", requestId);
    expect(res.status, res.text).toBe(503);
    const { error } = errorEnvelopeSchema.parse(res.body);
    expect(error.code).toBe("UPSTREAM_UNAVAILABLE");
    expect(error.traceId).toBeTruthy();
    expect(error.message).toContain("try again");
    expect(JSON.stringify(res.body)).not.toContain("127.0.0.1");
    expect(JSON.stringify(res.body)).not.toContain(String(port));
    await unchanged(draft.id);

    const [failed] = await h.events("draft.send_failed", requestId);
    expect(failed).toMatchObject({
      entityId: draft.id,
      actor: { kind: "user", role: "SUPPORT" },
    });
    expect(failed?.changes).toMatchObject({ reason: "connect", version: 1 });
    expect(JSON.stringify(failed?.changes)).not.toContain("127.0.0.1");
    expect(JSON.stringify(failed?.changes)).not.toContain(
      draft.body.slice(0, 20),
    );
    expect(
      (await h.events("draft.sent")).filter((e) => e.entityId === draft.id),
    ).toHaveLength(0);

    await h.stub.start(port);
    const again = await h.send(draft.id, { version: 1 });
    expect(again.status, again.text).toBe(200);
    expect(h.stub.messages).toHaveLength(1);
    expect(
      (await h.events("draft.sent")).filter((e) => e.entityId === draft.id),
    ).toHaveLength(1);
  });

  it("answers 503 with the reason timeout inside the deadline, and does not hold the draft for an edit", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    h.stub.setMode("hang");
    const requestId = "hung-1";
    const started = Date.now();
    const res = await h.send(draft.id, { version: 1 }, "SUPPORT", requestId);
    expect(res.status, res.text).toBe(503);
    expect(codeOf(res.body)).toBe("UPSTREAM_UNAVAILABLE");
    expect(Date.now() - started).toBeLessThan(500 + 1500);
    const [failed] = await h.events("draft.send_failed", requestId);
    expect(failed?.changes).toMatchObject({ reason: "timeout" });
    await unchanged(draft.id);

    // The lock went with the rolled-back transaction.
    const editStarted = Date.now();
    const edit = await h.patch(draft.id, {
      version: 1,
      body: "Edited after the timeout.",
    });
    expect(edit.status, edit.text).toBe(200);
    expect(Date.now() - editStarted).toBeLessThan(2000);
  });

  it("answers 503 with the reason rejected for a 550 on the recipient and a 554 after the text", async () => {
    const draft = await h.createDraft();
    for (const mode of ["refuse-rcpt", "reject-data"] as const) {
      h.stub.reset();
      h.stub.setMode(mode);
      const requestId = `rejected-${mode}`;
      const res = await h.send(draft.id, { version: 1 }, "SUPPORT", requestId);
      expect(res.status, `${mode} ${res.text}`).toBe(503);
      const [failed] = await h.events("draft.send_failed", requestId);
      expect(failed?.changes, mode).toMatchObject({ reason: "rejected" });
    }
    await unchanged(draft.id);
  });

  it("refuses a recipient changed by direct SQL to a real domain with 400, and the refusal row survives the rollback", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    await h.db().draft.update({
      where: { id: draft.id },
      data: { recipient: "someone@gmail.com" },
    });
    const requestId = "recipient-sql";
    const res = await h.send(draft.id, { version: 1 }, "SUPPORT", requestId);
    expect(res.status, res.text).toBe(400);
    const { error } = errorEnvelopeSchema.parse(res.body);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(error.details?.[0]?.path).toBe("recipient");
    expect(h.stub.connections).toBe(0);
    // Written after the transaction rolled back, so it is still there.
    const refusals = await h.events("draft.refused", requestId);
    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.changes).toMatchObject({ rule: "recipient" });
    expect(JSON.stringify(refusals[0])).not.toContain("gmail");
    await unchanged(draft.id);
  });

  it("refuses a text changed by direct SQL to hold a bank detail with 422, audited without the text, and sends nothing", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    const iban = "DE00 1234 5678 9012 3456 78";
    await h.db().draft.update({
      where: { id: draft.id },
      data: { body: `Please pay to ${iban} today.` },
    });
    const requestId = "content-sql";
    const res = await h.send(draft.id, { version: 1 }, "SUPPORT", requestId);
    expect(res.status, res.text).toBe(422);
    expect(codeOf(res.body)).toBe("DRAFT_CONTENT_REFUSED");
    expect(h.stub.connections).toBe(0);
    const refusals = await h.events("draft.refused", requestId);
    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.changes).toMatchObject({
      rule: "content",
      reason: "bank-detail",
    });
    expect(JSON.stringify(refusals[0])).not.toContain("1234 5678");
    await unchanged(draft.id);
  });
});

describe("a sender that is switched off", () => {
  let h: SendHarness;

  beforeAll(async () => {
    h = await startSendHarness({
      override: (builder) =>
        builder.overrideProvider(Mailer).useValue(new RefusingMailer()),
    });
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("says on the list that sending is switched off, while drafts can still be made", async () => {
    const draft = await h.createDraft();
    const res = await call(
      h.t,
      h.browser("SUPPORT"),
      "get",
      `${DRAFTS}?subjectNo=${draft.subjectNo}`,
    );
    expect(res.status, res.text).toBe(200);
    const list = draftListResponseSchema.parse(res.body);
    expect(list.meta.sendingEnabled).toBe(false);
    expect(list.data.map((found) => found.id)).toEqual([draft.id]);
  });

  it("answers 503 MAIL_DISABLED, keeps the draft, audits the reason disabled, and opens no connection", async () => {
    const draft = await h.createDraft();
    const requestId = "disabled-1";
    const res = await h.send(draft.id, { version: 1 }, "SUPPORT", requestId);
    expect(res.status, res.text).toBe(503);
    expect(codeOf(res.body)).toBe("MAIL_DISABLED");
    const [failed] = await h.events("draft.send_failed", requestId);
    expect(failed?.changes).toMatchObject({ reason: "disabled" });
    expect(h.stub.connections).toBe(0);
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row).toMatchObject({ status: "DRAFT", version: 1, sentById: null });
  });
});
