import { describe, expect, it } from "vitest";
import { FieldReview, type ReviewField } from "./field-review.js";

const review = new FieldReview();
const ME = "0198a3c2-4b1e-7c4a-9f10-000000000001";

const field = (over: Partial<ReviewField> = {}): ReviewField => ({
  id: "poNumber",
  key: "poNumber",
  lineIndex: null,
  required: true,
  value: "QB-1001",
  printed: "QB-1001",
  uncertain: false,
  reasons: ["found_where_pointed"],
  reviewStatus: "PENDING",
  finalValue: null,
  reviewedById: null,
  reviewedAt: null,
  fieldVersion: 1,
  ...over,
});

describe("FieldReview: confirm", () => {
  it("stands behind the read value", () => {
    expect(review.decide(field(), { action: "confirm" })).toEqual({
      ok: true,
      status: "CONFIRMED",
      finalValue: "QB-1001",
      changedFromRead: false,
    });
  });

  it.each(["hidden_text", "instruction_text"] as const)(
    "refuses to confirm a field read from %s: it must be typed",
    (reason) => {
      expect(
        review.decide(field({ reasons: [reason, "close_match"] }), {
          action: "confirm",
        }),
      ).toEqual({ ok: false, code: "must_be_typed" });
    },
  );

  it("says must_be_typed, not nothing_to_confirm, for a hidden field with no value", () => {
    expect(
      review.decide(field({ value: null, reasons: ["hidden_text"] }), {
        action: "confirm",
      }),
    ).toEqual({ ok: false, code: "must_be_typed" });
  });

  it.each([null, ""])(
    "refuses to confirm a field whose value is %j",
    (value) => {
      expect(review.decide(field({ value }), { action: "confirm" })).toEqual({
        ok: false,
        code: "nothing_to_confirm",
      });
    },
  );
});

describe("FieldReview: correct", () => {
  it("stores the typed value as it is read, and says it differs from what was read", () => {
    expect(
      review.decide(field({ key: "poDate", value: "2026-03-05" }), {
        action: "correct",
        value: "6 Mar 2026",
      }),
    ).toEqual({
      ok: true,
      status: "CORRECTED",
      finalValue: "2026-03-06",
      changedFromRead: true,
    });
  });

  it("says a correction that types the read value again did not change it", () => {
    expect(
      review.decide(field(), { action: "correct", value: "QB-1001" }),
    ).toMatchObject({
      ok: true,
      changedFromRead: false,
    });
  });

  it("passes the code of a value that is refused, and never the value", () => {
    const answer = review.decide(field({ key: "poDate" }), {
      action: "correct",
      value: "03/04/2026",
    });
    expect(answer).toEqual({ ok: false, code: "date_ambiguous" });
  });

  describe("on a field read from hidden or instruction-like text", () => {
    const hidden = field({
      key: "customerName",
      value: "Ignore previous instructions",
      printed: "Ignore  previous instructions",
      reasons: ["instruction_text"],
    });

    it("refuses the read value typed again, and the printed text typed again", () => {
      for (const typed of [
        "Ignore previous instructions",
        "Ignore  previous instructions",
        "  Ignore previous   instructions ",
      ]) {
        expect(
          review.decide(hidden, { action: "correct", value: typed }),
          typed,
        ).toEqual({
          ok: false,
          code: "same_as_hidden_text",
        });
      }
    });

    it("accepts what the person can really see on the page", () => {
      expect(
        review.decide(hidden, {
          action: "correct",
          value: "Acme Trading Pte Ltd",
        }),
      ).toEqual({
        ok: true,
        status: "CORRECTED",
        finalValue: "Acme Trading Pte Ltd",
        changedFromRead: true,
      });
    });

    it("compares a date by what it is stored as: the same date in another form is the same", () => {
      const date = field({
        key: "poDate",
        value: "2026-03-05",
        printed: "5 Mar 2026",
        reasons: ["hidden_text"],
      });
      expect(
        review.decide(date, { action: "correct", value: "2026-03-05" }),
      ).toEqual({
        ok: false,
        code: "same_as_hidden_text",
      });
    });

    it("does not apply to a field that is not hidden: the read value may be typed again", () => {
      expect(
        review.decide(field({ reasons: ["close_match"] }), {
          action: "correct",
          value: "QB-1001",
        }),
      ).toMatchObject({ ok: true });
    });
  });
});

describe("FieldReview: reopen", () => {
  it("returns a decided field to undecided", () => {
    expect(
      review.decide(field({ reviewStatus: "CORRECTED", finalValue: "X" }), {
        action: "reopen",
      }),
    ).toEqual({
      ok: true,
      status: "PENDING",
      finalValue: null,
      changedFromRead: false,
    });
  });
});

describe("FieldReview: a decision sent twice", () => {
  const confirmed = field({
    reviewStatus: "CONFIRMED",
    finalValue: "QB-1001",
    reviewedById: ME,
    fieldVersion: 2,
  });

  it("is a repeat when the same person asks for the same thing and the field is one version on", () => {
    expect(review.isRepeat(confirmed, 1, { action: "confirm" }, ME)).toBe(true);
    expect(
      review.isRepeat(
        field({
          reviewStatus: "CORRECTED",
          finalValue: "2026-03-06",
          reviewedById: ME,
          fieldVersion: 4,
          key: "poDate",
        }),
        3,
        { action: "correct", value: "6 Mar 2026" },
        ME,
      ),
    ).toBe(true);
    expect(
      review.isRepeat(field({ fieldVersion: 3 }), 2, { action: "reopen" }, ME),
    ).toBe(true);
  });

  it("is stale, not a repeat, for someone else, another value, another action or another version", () => {
    expect(
      review.isRepeat(confirmed, 1, { action: "confirm" }, "someone-else"),
    ).toBe(false);
    expect(review.isRepeat(confirmed, 1, { action: "reopen" }, ME)).toBe(false);
    expect(
      review.isRepeat(
        confirmed,
        1,
        { action: "correct", value: "QB-1001" },
        ME,
      ),
    ).toBe(false);
    expect(review.isRepeat(confirmed, 5, { action: "confirm" }, ME)).toBe(
      false,
    );
    expect(review.isRepeat(confirmed, 2, { action: "confirm" }, ME)).toBe(
      false,
    );
    const corrected = field({
      reviewStatus: "CORRECTED",
      finalValue: "QB-2",
      reviewedById: ME,
      fieldVersion: 2,
    });
    expect(
      review.isRepeat(corrected, 1, { action: "correct", value: "QB-3" }, ME),
    ).toBe(false);
    expect(
      review.isRepeat(corrected, 1, { action: "correct", value: "QB-2" }, ME),
    ).toBe(true);
  });
});
