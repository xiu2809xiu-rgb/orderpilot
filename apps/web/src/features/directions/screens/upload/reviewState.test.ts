import { describe, expect, it } from "vitest";
import { foundField } from "./fieldsHarness";
import {
  CONFIRM_DOCUMENT_ID,
  needsPerson,
  nextTarget,
  PAYEE_CARD_ID,
  questionsLeft,
  type PayeeProgress,
} from "./reviewState";

describe("who gets paid, among what is left", () => {
  const questions = (payee: PayeeProgress) => ({
    typeLeft: false,
    typed: true,
    payee,
  });

  it.each([
    ["left", 1, PAYEE_CARD_ID],
    ["open", 1, PAYEE_CARD_ID],
    ["decided", 0, CONFIRM_DOCUMENT_ID],
    [null, 0, CONFIRM_DOCUMENT_ID],
  ] as const)(
    "counts %s as %i, and focus then goes to %s",
    (payee, left, target) => {
      expect(questionsLeft(questions(payee))).toBe(left);
      expect(nextTarget([], [], null, questions(payee))).toBe(target);
    },
  );
});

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
