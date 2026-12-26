import { describe, expect, it } from "vitest";
import { ConflictError } from "../../../common/domain-error.js";
import { prepaymentDueOf } from "./payment-gate.js";

describe("the prepayment the gate waits for", () => {
  it("is the percent of the total, to the cent", () => {
    expect(prepaymentDueOf("1250.50", "30")).toBe("375.15");
    expect(prepaymentDueOf("100.00", "100")).toBe("100.00");
    expect(prepaymentDueOf("0.05", "50")).toBe("0.03");
  });

  it("is none only when the order asks for none", () => {
    expect(prepaymentDueOf("1250.50", "0")).toBeNull();
  });

  // #500's review: scaling the total first overflowed past 15 whole digits.
  it("holds a total of 15 whole digits at 100%, with no crash", () => {
    expect(prepaymentDueOf("20000000000000.00", "100")).toBe(
      "20000000000000.00",
    );
    expect(prepaymentDueOf("999999999999999.99", "100")).toBe(
      "999999999999999.99",
    );
  });

  it("refuses a due amount too large to hold, rather than crash", () => {
    expect(() => prepaymentDueOf("999999999999999.9999", "100")).toThrow(
      ConflictError,
    );
    expect(() => prepaymentDueOf("999999999999999.00", "150")).toThrow(
      ConflictError,
    );
  });

  // Null would mean "nothing due" and open the gate, so a bad figure fails closed.
  it.each([
    ["abc", "30"],
    ["100.00", "thirty"],
    ["", "30"],
  ])("refuses a figure that is not a number (%s, %s)", (total, percent) => {
    expect(() => prepaymentDueOf(total, percent)).toThrow(ConflictError);
  });
});
