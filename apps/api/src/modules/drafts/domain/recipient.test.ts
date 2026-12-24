import { describe, expect, it } from "vitest";
import { parseRecipient, placeholderRecipientOf } from "./recipient.js";

const refusal = (input: string) => {
  const parsed = parseRecipient(input);
  return parsed.ok ? "accepted" : parsed.refusal;
};

describe("parseRecipient", () => {
  it("accepts an address on a domain reserved for tests, trimmed and lower-cased", () => {
    for (const address of [
      "c-0001@customers.example.test",
      "a@example.com",
      "a.b+c-d_e@mail.example.net",
      "a@example.org",
      "a@something.example",
      "a@anything.test",
      "a@nothing.invalid",
      "a@customers.example.com",
    ]) {
      expect(parseRecipient(address).ok, address).toBe(true);
    }
    expect(parseRecipient("  Buyer@EXAMPLE.COM \t")).toEqual({
      ok: true,
      address: "buyer@example.com",
      domain: "example.com",
    });
  });

  it("refuses a well-formed address on a real domain, whatever its case", () => {
    for (const address of [
      "someone@gmail.com",
      "someone@GMAIL.COM",
      "someone@spectra.com.sg",
      "someone@example.com.evil.com",
      "someone@notexample.com",
      "someone@evil-example.org.cn",
      "someone@test.com",
      "someone@example.test.com",
    ]) {
      expect(refusal(address), address).toBe("domain");
    }
  });

  it("refuses a display name, a list, brackets, quotes and spaces", () => {
    for (const address of [
      "Buyer <buyer@example.com>",
      "<buyer@example.com>",
      "a@example.com, b@example.com",
      "a@example.com; b@example.com",
      "a@example.com b@example.com",
      '"a b"@example.com',
      "a b@example.com",
      "a@@example.com",
      "a@b@example.com",
      "@example.com",
      "a@",
      "a",
    ]) {
      expect(refusal(address), address).toBe("form");
    }
  });

  it("refuses a control character: CR, LF, NUL and a tab", () => {
    for (const address of [
      "a@example.com\r\nBcc: x@example.com",
      "a\r@example.com",
      "a\n@example.com",
      "a\0@example.com",
      "a@exam\0ple.com",
      "a\t@example.com",
    ]) {
      expect(refusal(address), JSON.stringify(address)).toBe("form");
    }
  });

  it("refuses a percent sign, a letter that only looks like one, and a name outside a to z", () => {
    for (const address of [
      "a%b@example.com",
      "a@example.com%0d",
      // Kelvin sign, which lower-cases to a plain k.
      "a@\u212A.example.test",
      // Cyrillic a and a dotted capital I.
      "\u0430@example.com",
      "\u0130@example.com",
      "a@exämple.com",
      "a@example.com\u200b",
    ]) {
      expect(refusal(address), JSON.stringify(address)).toBe("form");
    }
  });

  it("refuses an empty address, one over 254 characters and a local part over 64", () => {
    expect(refusal("")).toBe("empty");
    expect(refusal("   ")).toBe("empty");
    expect(refusal(`${"a".repeat(250)}@example.com`)).toBe("too-long");
    expect(refusal(`${"a".repeat(65)}@example.com`)).toBe("form");
    expect(refusal(`${"a".repeat(64)}@example.com`)).toBe("accepted");
  });

  it("refuses dots in the wrong place and a domain with a bad label", () => {
    for (const address of [
      ".a@example.com",
      "a.@example.com",
      "a..b@example.com",
      "a@.example.com",
      "a@example..com",
      "a@-x.example.com",
      "a@x-.example.com",
      "a@example",
    ]) {
      expect(refusal(address), address).toBe("form");
    }
  });
});

describe("placeholderRecipientOf", () => {
  it("builds a made-up address from the customer's number that the rule accepts", () => {
    expect(placeholderRecipientOf("C-0001")).toBe(
      "c-0001@customers.example.test",
    );
    for (const no of ["C-10010", "CUST 7", "C_9/1", "", null, "---", "É-1"]) {
      expect(parseRecipient(placeholderRecipientOf(no)).ok, String(no)).toBe(
        true,
      );
    }
  });
});
