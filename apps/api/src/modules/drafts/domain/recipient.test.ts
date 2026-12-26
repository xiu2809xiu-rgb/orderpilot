import { describe, expect, it } from "vitest";
import { parseReservedAddress } from "../../mail/domain/reserved-address.js";
import { placeholderRecipientOf } from "./recipient.js";

describe("placeholderRecipientOf", () => {
  it("builds a made-up address from the customer's number that the rule accepts", () => {
    expect(placeholderRecipientOf("C-0001")).toBe(
      "c-0001@customers.example.test",
    );
    for (const no of ["C-10010", "CUST 7", "C_9/1", "", null, "---", "É-1"]) {
      expect(
        parseReservedAddress(placeholderRecipientOf(no)).ok,
        String(no),
      ).toBe(true);
    }
  });
});
