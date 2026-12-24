import { describe, expect, it } from "vitest";
import {
  DOCUMENT_REVIEW_REFUSALS,
  DOCUMENT_VALUE_CODES,
  documentConfirmPath,
  documentDecisionBodySchema,
  documentFieldDecisionBodySchema,
  documentFieldReviewPath,
  documentLineDecisionBodySchema,
  documentLineReviewPath,
  documentReopenPath,
  documentTypeDecisionBodySchema,
  documentTypePath,
  documentValueCodeOf,
  documentValueSchemaFor,
  documentValueSchemas,
} from "./document-review.js";
import {
  DOCUMENT_VALUE_KINDS,
  PO_DOCUMENT_FIELD_KEYS,
} from "./document-fields.js";

const codeOf = (kind: keyof typeof documentValueSchemas, typed: string) => {
  const result = documentValueSchemas[kind].safeParse(typed);
  return result.success ? "ok" : documentValueCodeOf(result.error);
};

describe("the schema of a typed value, by kind", () => {
  it("has one for every kind and every key of a PO field", () => {
    expect(Object.keys(documentValueSchemas).sort()).toEqual(
      [...DOCUMENT_VALUE_KINDS].sort(),
    );
    for (const key of PO_DOCUMENT_FIELD_KEYS) {
      expect(documentValueSchemaFor(key).safeParse("A").success, key).toBe(
        true,
      );
    }
  });

  it("names the first problem by its code, and nothing else", () => {
    expect(codeOf("text", "")).toBe("blank");
    expect(codeOf("text", "a".repeat(301))).toBe("too_long");
    expect(codeOf("text", "a\nb")).toBe("line_break");
    expect(codeOf("text", "a\u200Bb")).toBe("unseen_character");
    expect(codeOf("text", "Acme")).toBe("ok");
  });

  it("checks the length before it looks at the characters, so a huge value costs one count", () => {
    expect(codeOf("text", `${"a".repeat(301)}\n`)).toBe("too_long");
  });

  it("lets only an address run over lines", () => {
    expect(codeOf("address", "A\nB")).toBe("ok");
    expect(codeOf("address", "A\r\nB")).toBe("ok");
    expect(codeOf("address", "A\u2029B")).toBe("line_break");
    for (const kind of [
      "text",
      "date",
      "money",
      "quantity",
      "currency",
    ] as const) {
      expect(codeOf(kind, "1\n2"), kind).toBe("line_break");
    }
  });

  it("answers bad_format for an issue that carries no code of the list", () => {
    const result = documentValueSchemas.text.safeParse(5);
    expect(result.success).toBe(false);
    if (!result.success)
      expect(documentValueCodeOf(result.error)).toBe("bad_format");
  });
});

describe("the bodies of a decision", () => {
  it("takes confirm, correct and reopen of a field, each with the version it saw", () => {
    expect(
      documentFieldDecisionBodySchema.parse({
        action: "confirm",
        fieldVersion: 1,
      }),
    ).toEqual({
      action: "confirm",
      fieldVersion: 1,
    });
    expect(
      documentFieldDecisionBodySchema.parse({
        action: "correct",
        fieldVersion: 2,
        value: "X",
      }),
    ).toEqual({ action: "correct", fieldVersion: 2, value: "X" });
    expect(
      documentFieldDecisionBodySchema.safeParse({
        action: "reopen",
        fieldVersion: 3,
      }).success,
    ).toBe(true);
  });

  it("refuses an action it does not know, a missing or zero version, and a correction with no value", () => {
    for (const body of [
      { action: "delete", fieldVersion: 1 },
      { action: "confirm" },
      { action: "confirm", fieldVersion: 0 },
      { action: "confirm", fieldVersion: 1.5 },
      { action: "confirm", fieldVersion: "1" },
      { action: "correct", fieldVersion: 1 },
      { action: "correct", fieldVersion: 1, value: 5 },
    ]) {
      expect(
        documentFieldDecisionBodySchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it("refuses a value past 2000 characters with a code, before the kind is known", () => {
    const result = documentFieldDecisionBodySchema.safeParse({
      action: "correct",
      fieldVersion: 1,
      value: "a".repeat(2001),
    });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues[0]?.message).toBe("too_long");
  });

  it("takes a line and a document decision by the document's version", () => {
    expect(
      documentLineDecisionBodySchema.safeParse({
        action: "drop",
        documentVersion: 4,
      }).success,
    ).toBe(true);
    expect(
      documentLineDecisionBodySchema.safeParse({
        action: "restore",
        documentVersion: 4,
      }).success,
    ).toBe(true);
    expect(
      documentLineDecisionBodySchema.safeParse({ action: "drop" }).success,
    ).toBe(false);
    expect(
      documentLineDecisionBodySchema.safeParse({
        action: "confirm",
        documentVersion: 4,
      }).success,
    ).toBe(false);
    expect(
      documentDecisionBodySchema.safeParse({ documentVersion: 1 }).success,
    ).toBe(true);
    expect(
      documentDecisionBodySchema.safeParse({ fieldVersion: 1 }).success,
    ).toBe(false);
  });
});

describe("the codes and the paths", () => {
  it("lists every code once, with the value codes first", () => {
    expect(new Set(DOCUMENT_REVIEW_REFUSALS).size).toBe(
      DOCUMENT_REVIEW_REFUSALS.length,
    );
    expect(
      DOCUMENT_REVIEW_REFUSALS.slice(0, DOCUMENT_VALUE_CODES.length),
    ).toEqual([...DOCUMENT_VALUE_CODES]);
    for (const code of [
      "must_be_typed",
      "nothing_to_confirm",
      "same_as_hidden_text",
      "stale",
      "not_in_review",
      "fields_left",
      "warning_blocks_confirm",
      "already_stored",
    ]) {
      expect(DOCUMENT_REVIEW_REFUSALS).toContain(code);
    }
  });

  it("holds the three codes of a type decision once each, must_be_chosen with the 400 group", () => {
    for (const code of ["must_be_chosen", "type_left", "not_classified"]) {
      expect(DOCUMENT_REVIEW_REFUSALS.filter((c) => c === code)).toHaveLength(
        1,
      );
    }
    const at = (code: string) =>
      DOCUMENT_REVIEW_REFUSALS.indexOf(
        code as (typeof DOCUMENT_REVIEW_REFUSALS)[number],
      );
    expect(at("must_be_chosen")).toBeLessThan(at("stale"));
    expect(at("type_left")).toBeGreaterThan(at("stale"));
    expect(at("not_classified")).toBeGreaterThan(at("stale"));
  });

  it("holds not_read_as_type once, in the 409 group", () => {
    expect(
      DOCUMENT_REVIEW_REFUSALS.filter((c) => c === "not_read_as_type"),
    ).toHaveLength(1);
    expect(
      DOCUMENT_REVIEW_REFUSALS.indexOf("not_read_as_type"),
    ).toBeGreaterThan(DOCUMENT_REVIEW_REFUSALS.indexOf("stale"));
  });

  it("holds order_made once, in the 409 group, after the type codes", () => {
    expect(DOCUMENT_REVIEW_REFUSALS.filter((c) => c === "order_made")).toEqual([
      "order_made",
    ]);
    expect(DOCUMENT_REVIEW_REFUSALS.indexOf("order_made")).toBeGreaterThan(
      DOCUMENT_REVIEW_REFUSALS.indexOf("not_read_as_type"),
    );
  });

  it("builds the paths, with a field id that holds brackets encoded", () => {
    expect(documentFieldReviewPath("abc", "lines.unitPrice[0]")).toBe(
      "/api/v1/documents/abc/fields/lines.unitPrice%5B0%5D/review",
    );
    expect(documentLineReviewPath("abc", 2)).toBe(
      "/api/v1/documents/abc/lines/2/review",
    );
    expect(documentConfirmPath("abc")).toBe("/api/v1/documents/abc/confirm");
    expect(documentReopenPath("abc")).toBe("/api/v1/documents/abc/reopen");
    expect(documentTypePath("abc")).toBe("/api/v1/documents/abc/type");
  });
});

describe("the body of a decision about a type (A-1)", () => {
  it("takes a confirm and a change to one of the seven, each with the version seen", () => {
    expect(
      documentTypeDecisionBodySchema.safeParse({
        action: "confirm",
        documentVersion: 2,
      }).success,
    ).toBe(true);
    expect(
      documentTypeDecisionBodySchema.safeParse({
        action: "change",
        type: "AWB",
        documentVersion: 2,
      }).success,
    ).toBe(true);
  });

  it("refuses a type outside the seven, an unknown action, a change with no type and a version of 0", () => {
    const refused = (body: unknown) =>
      documentTypeDecisionBodySchema.safeParse(body).success;
    expect(
      refused({ action: "change", type: "SPR_FORM", documentVersion: 2 }),
    ).toBe(false);
    expect(refused({ action: "reopen", documentVersion: 2 })).toBe(false);
    expect(refused({ action: "change", documentVersion: 2 })).toBe(false);
    expect(refused({ action: "confirm", documentVersion: 0 })).toBe(false);
  });
});
