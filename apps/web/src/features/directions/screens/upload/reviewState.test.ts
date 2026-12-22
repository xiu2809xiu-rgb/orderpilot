import { describe, expect, it } from "vitest";
import { foundField } from "./fieldsHarness";
import { needsPerson } from "./reviewState";

describe("needsPerson", () => {
  it("leaves a clear, optional, read amount due and balance for a person (S20, the page's half)", () => {
    const clear = { required: false, uncertain: false, confidence: 0.95 };
    expect(
      needsPerson(foundField({ ...clear, id: "amountDue", key: "amountDue" })),
    ).toBe(true);
    expect(
      needsPerson(
        foundField({ ...clear, id: "balanceDue", key: "balanceDue" }),
      ),
    ).toBe(true);
  });

  it("still leaves a clear, optional, read field to be confirmed as read", () => {
    expect(
      needsPerson(
        foundField({
          required: false,
          id: "validUntil",
          key: "validUntil",
          value: "2026-12-31",
        }),
      ),
    ).toBe(false);
  });
});
