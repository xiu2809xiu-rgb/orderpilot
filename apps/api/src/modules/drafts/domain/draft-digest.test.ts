import { describe, expect, it } from "vitest";
import { draftDigest } from "./draft-digest.js";

describe("draftDigest", () => {
  it("is a SHA-256 in hex, the same for the same message", () => {
    expect(draftDigest("a@example.com", "Hi", "Text")).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(draftDigest("a@example.com", "Hi", "Text")).toBe(
      draftDigest("a@example.com", "Hi", "Text"),
    );
  });

  it("differs when a character moves from the subject to the body, or from the recipient to the subject", () => {
    expect(draftDigest("a@example.com", "Hi x", "Text")).not.toBe(
      draftDigest("a@example.com", "Hi", "x Text"),
    );
    expect(draftDigest("a@example.com", "Hi", "Text")).not.toBe(
      draftDigest("a@example.comHi", "", "Text"),
    );
    expect(draftDigest("a", "b\nc", "d")).not.toBe(
      draftDigest("a", "b", "c\nd"),
    );
  });
});
