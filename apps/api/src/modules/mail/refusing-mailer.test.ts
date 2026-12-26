import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeSmtpServer } from "../../../test/support/fake-smtp-server.js";
import { OutboundMail } from "./domain/outbound-mail.js";
import { MailDisabledError } from "./mail-failure.js";
import { RefusingMailer } from "./refusing-mailer.js";

const stub = new FakeSmtpServer();
beforeEach(async () => {
  await stub.start();
});
afterEach(async () => {
  await stub.stop();
  stub.reset();
});

describe("RefusingMailer", () => {
  it("throws MailDisabledError and opens no connection", async () => {
    const made = OutboundMail.of({
      to: "a@example.test",
      subject: "s",
      text: "t",
      messageId: "<a@example.test>",
    });
    if (!made.ok) throw new Error("test message refused");
    await expect(new RefusingMailer().send()).rejects.toBeInstanceOf(
      MailDisabledError,
    );
    expect(stub.connections).toBe(0);
  });
});
