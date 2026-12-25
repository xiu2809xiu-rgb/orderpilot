import { describe, expect, it } from "vitest";
import { MailDisabledRefusedError } from "./draft-errors.js";

describe("MailDisabledRefusedError", () => {
  it("is a 503 with a code of its own, and its words name no host and no port", () => {
    const error = new MailDisabledRefusedError();
    expect(error.code).toBe("MAIL_DISABLED");
    expect(error.httpStatus).toBe(503);
    expect(error.message).toBe(
      "Sending is switched off here. Your draft is kept.",
    );
    expect(error.message).not.toMatch(/\d/);
  });
});
