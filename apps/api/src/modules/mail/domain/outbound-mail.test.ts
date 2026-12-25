import { describe, expect, it } from "vitest";
import { OutboundMail, type OutboundMailInput } from "./outbound-mail.js";

const ID = "<draft-0a1b2c3d-v3@orderpilot.example.test>";

const good: OutboundMailInput = {
  to: "c-0001@customers.example.test",
  subject: "Your order",
  text: "Hello,\r\nYour order ships soon.",
  messageId: ID,
};

const refusal = (change: Partial<OutboundMailInput>): string => {
  const result = OutboundMail.of({ ...good, ...change });
  return result.ok ? "accepted" : result.refusal;
};

describe("OutboundMail.of", () => {
  it("builds a message from four plain parts", () => {
    const result = OutboundMail.of(good);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mail).toMatchObject({
        to: good.to,
        subject: good.subject,
        text: good.text,
        messageId: ID,
      });
    }
  });

  it("refuses an address on a real domain", () => {
    expect(refusal({ to: "someone@gmail.com" })).toBe("to");
    expect(refusal({ to: "someone@example.com.evil.com" })).toBe("to");
  });

  it("refuses a display name, two addresses, a comma, a quote, an angle bracket and a control character in the address", () => {
    for (const to of [
      "Buyer <b@example.test>",
      "a@example.test b@example.test",
      "a@example.test,b@example.test",
      '"a"@example.test',
      "<a@example.test>",
      "a@example.test\r\n",
      "a@example.test\n",
      "a@example.test\0",
      "A@EXAMPLE.TEST",
      " a@example.test",
    ]) {
      expect(refusal({ to }), JSON.stringify(to)).toBe("to");
    }
  });

  it("refuses a subject with a line break or a NUL, an empty one and one of 151 characters", () => {
    for (const subject of [
      "a\r\nBcc: x@example.test",
      "a\nb",
      "a\rb",
      "a\0b",
      "",
      "x".repeat(151),
    ]) {
      expect(refusal({ subject }), JSON.stringify(subject)).toBe("subject");
    }
    expect(refusal({ subject: "x".repeat(150) })).toBe("accepted");
  });

  it("refuses a text with a NUL, an empty one and one of 4001 characters, and takes line breaks and 4000 characters", () => {
    for (const text of ["a\0b", "", "x".repeat(4001)]) {
      expect(refusal({ text }), JSON.stringify(text.slice(0, 5))).toBe("text");
    }
    expect(refusal({ text: "x".repeat(4000) })).toBe("accepted");
    expect(refusal({ text: "a\r\n.\r\nb\n\nc" })).toBe("accepted");
  });

  it("refuses a message id with a space, a second @, a real domain, a line break, no brackets or an upper-case letter", () => {
    for (const messageId of [
      "<draft 1@orderpilot.example.test>",
      "<draft@1@orderpilot.example.test>",
      "<draft-1@gmail.com>",
      "<draft-1@orderpilot.example.test>\r\nBcc: a@b.c",
      "draft-1@orderpilot.example.test",
      "<Draft-1@orderpilot.example.test>",
      "<@orderpilot.example.test>",
      `<${"a".repeat(201)}@orderpilot.example.test>`,
    ]) {
      expect(refusal({ messageId }), JSON.stringify(messageId)).toBe(
        "message-id",
      );
    }
  });

  it("is not reachable by `new`: the constructor is private", () => {
    const source = OutboundMail as unknown as { prototype: object };
    expect(Object.keys(source.prototype)).toEqual([]);
  });
});

describe("OutboundMail.messageIdFor", () => {
  it("is the draft, the version and the sender's domain", () => {
    expect(
      OutboundMail.messageIdFor("0a1b2c3d", 3, "orderpilot.example.test"),
    ).toBe(ID);
  });

  it("is a message id that OutboundMail.of accepts, for a real draft id", () => {
    const messageId = OutboundMail.messageIdFor(
      "6f1c3a52-8d3e-4c5a-9a47-2b9e7c1d4f00",
      12,
      "example.test",
    );
    expect(OutboundMail.of({ ...good, messageId }).ok).toBe(true);
  });
});
