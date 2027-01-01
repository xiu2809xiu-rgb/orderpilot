import { describe, expect, it } from "vitest";
import { foundField } from "./fieldsHarness";
import type { FoundField } from "./foundFields";
import {
  CONFIRM_DOCUMENT_ID,
  needsPerson,
  nextTarget,
  PAYEE_CARD_ID,
  progressOf,
  questionsLeft,
  whileRunning,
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

describe("what is left to check, and whether anything is decided", () => {
  const decided = (field: FoundField): FoundField => ({
    ...field,
    review: { ...field.review, status: "CONFIRMED" },
  });
  const sure = foundField();
  const unsure = foundField({
    id: "currency",
    key: "currency",
    uncertain: true,
  });
  const inLine = foundField({
    id: "lines.quantity[0]",
    key: "lines.quantity",
    lineIndex: 0,
    uncertain: true,
  });
  const line = (dropped: boolean) => [{ lineIndex: 0, dropped }];
  const asked = { typed: true, payee: null } as const;

  it.each([
    [
      "nothing is decided",
      [sure, unsure, inLine],
      line(false),
      undefined,
      2,
      false,
    ],
    [
      "the type is asked",
      [sure, unsure],
      [],
      { ...asked, typeLeft: true },
      1,
      false,
    ],
    [
      "a clear field is decided",
      [decided(sure), unsure],
      [],
      undefined,
      1,
      true,
    ],
    [
      "one to check is decided",
      [sure, decided(unsure), inLine],
      line(false),
      undefined,
      1,
      true,
    ],
    [
      "its line was left out",
      [sure, unsure, inLine],
      line(true),
      undefined,
      1,
      true,
    ],
    [
      "only the type is decided",
      [sure, unsure],
      [],
      { ...asked, typeLeft: false },
      1,
      true,
    ],
  ] as const)("when %s", (_, fields, lines, questions, toCheck, begun) => {
    expect(progressOf(fields, lines, questions)).toMatchObject({
      toCheck,
      begun,
    });
  });
});

describe("what a button shows while a decision is on its way", () => {
  it.each([
    [null, "idle", false],
    ["found-confirm-poNumber", "working", false],
    ["found-confirm-currency", "idle", true],
  ] as const)(
    "with %s running, Confirm PO number is %s, and off: %s",
    (running, progress, disabled) => {
      expect(whileRunning(running, "found-confirm-poNumber")).toEqual({
        progress,
        disabled,
      });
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
