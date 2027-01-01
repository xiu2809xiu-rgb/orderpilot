import { describe, expect, it } from "vitest";
import {
  MailDisabledRefusedError,
  NoteToWriterError,
  RequestOpenError,
} from "./draft-errors.js";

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

describe("what tells a refusal from another one with the same code", () => {
  it("is the kind, for a second open request beside the 409 of five open drafts", () => {
    const error = new RequestOpenError();
    expect(error.code).toBe("CONFLICT");
    expect(error.details).toEqual([{ path: "kind", message: "request_open" }]);
  });

  it("is the body, for a note to the writer beside the 400 of an address", () => {
    const error = new NoteToWriterError();
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(error.details?.map(({ path }) => path)).toEqual(["body"]);
  });
});
