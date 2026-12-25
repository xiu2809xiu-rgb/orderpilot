import { describe, expect, it } from "vitest";
import {
  failureOf,
  MailDisabledError,
  MailUnavailableError,
} from "./mail-failure.js";

const coded = (code: string, responseCode?: number): unknown =>
  Object.assign(new Error("smtp.example.test:2525 said no"), {
    code,
    responseCode,
  });

describe("failureOf", () => {
  it("maps the library's error codes to connect, timeout and rejected", () => {
    for (const code of [
      "ECONNECTION",
      "ESOCKET",
      "ECONNREFUSED",
      "ENOTFOUND",
    ]) {
      expect(failureOf(coded(code)), code).toBe("connect");
    }
    expect(failureOf(coded("ETIMEDOUT"))).toBe("timeout");
    for (const code of ["EENVELOPE", "EMESSAGE", "EPROTOCOL", "EAUTH"]) {
      expect(failureOf(coded(code)), code).toBe("rejected");
    }
  });

  it("maps a server reply of 4xx or 5xx to rejected, with or without a code", () => {
    expect(failureOf({ responseCode: 550 })).toBe("rejected");
    expect(failureOf({ responseCode: 421 })).toBe("rejected");
    expect(failureOf(coded("EWHATEVER", 554))).toBe("rejected");
    expect(failureOf({ responseCode: 250 })).toBe("connect");
  });

  it("maps anything it does not know to connect, from a value of any shape", () => {
    for (const value of [
      undefined,
      null,
      "boom",
      42,
      {},
      { code: 7 },
      new Error("x"),
    ]) {
      expect(failureOf(value), JSON.stringify(value)).toBe("connect");
    }
  });
});

describe("the mail errors", () => {
  it("carry a reason and never a host or a port", () => {
    const error = new MailUnavailableError("connect");
    expect(error.reason).toBe("connect");
    expect(error.message).not.toMatch(/\d{2,}/);
    expect(new MailDisabledError().reason).toBe("disabled");
  });
});
