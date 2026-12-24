import { describe, expect, it } from "vitest";
import { isMailpitHost } from "./mail-destination.js";

describe("isMailpitHost", () => {
  it("accepts the compose service, localhost and the two loopback addresses", () => {
    for (const host of [
      "mailpit",
      "localhost",
      "127.0.0.1",
      "::1",
      "MAILPIT",
    ]) {
      expect(isMailpitHost(host), host).toBe(true);
    }
  });

  it("refuses a real provider, a private address and every look-alike", () => {
    for (const host of [
      "smtp.gmail.com",
      "10.0.0.5",
      "mailpit.evil.com",
      "127.0.0.1.evil.com",
      "127.0.0.2",
      "0.0.0.0",
      "[::1]",
      "localhost.",
      "mailpit:25",
      "mailpit/",
      "",
      " ",
    ]) {
      expect(isMailpitHost(host), host).toBe(false);
    }
  });
});
